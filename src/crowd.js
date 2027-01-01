// Spectators: instanced people with sculpted bodies and faces. Men, women and children of varied height,
// build and skin tone stand or sit, breathe and sway, clap, wave, cheer with both arms up when the race gets
// exciting, stand up and cheer when the leader or the player goes by, turn their heads to follow the cars, fly
// flags, open umbrellas and pull on ponchos in the rain, and hold up phones at night.
//
// Body: lathe-turned torso, hips, limbs with elbows and knees, hands and shoes, plus jacket / hoodie / scarf
// variants, all in one merged mesh. Pose, clothing colours, team-merch prints, fabric folds (a canvas fold map
// used as bump and shade) and the reactions run in the vertex and fragment shaders from per-instance attributes
// and a few shared uniforms (time, excitement, rain, the nearest cars), so nothing is allocated per frame.
// Heads: a sculpted head with a face atlas (eyes, brows, nose, lips, beards, sunglasses; skin tone applied
// through a mask so eyes and teeth stay white), with separate hair styles and hats drawn on top.
//
// Level of detail by distance: the fans are grouped into cells about 36 m across; each cell has a full, a mid
// and a far (single merged mesh with the head) version, and the cell's distance to the camera picks one each
// frame (cells are also frustum-culled). people.js reuses the body, head, hair and hats for marshals and crews.
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';
import { SKY_SHARED } from './sky.js';
import { buildGlows } from './terrain.js';

export const SKIN = [0xf7dccb, 0xf1c9ab, 0xe6b48f, 0xd9a07a, 0xc68863, 0xad7350, 0x956040, 0x7b4a2f, 0x613a24, 0x4a2c1c, 0xf3d2b8, 0xe2b996];
const SHIRTS = [0xe8463c, 0xf2c230, 0x2f7de1, 0xf4f4f4, 0x33b36b, 0xff7a1a, 0x9b59d0, 0x1d3f9a, 0x0fb5a6, 0xd6336c, 0x8bc926, 0x222222,
  0xe9e4d8, 0x7a8a99, 0xb03a48, 0x3d5a80, 0x6b8f71, 0xc9b79c];
const FLAG_COLS = [0xff6a13, 0x0fb5a6, 0x1d3f9a, 0xd6336c, 0x8bc926, 0x6b3fd1, 0xe8463c, 0xf2c230, 0x2f7de1, 0x33b36b];
const PANTS = [0x2f4a7a, 0x3b5b8c, 0x22324f, 0x1e1e22, 0x9a8a62, 0x5d6168, 0xc2b28f, 0x3a3a40, 0x4a5a6a, 0x6b5a48];
const JACKETS = [0x1e2a3a, 0x7a1f1f, 0x2d4a2d, 0x3a3a40, 0xc9a227, 0x1d3f9a, 0xb5541c, 0x4a2f5a, 0x55606b, 0x8c8172];
const UMBRELLA = [0x1d3f9a, 0xe8463c, 0xf2c230, 0x222222, 0x33b36b, 0xf4f4f4, 0x9b59d0, 0x0fb5a6, 0xff7a1a];
export const HAIR_COLS = [0x16110d, 0x221812, 0x2f2017, 0x45301f, 0x5e432b, 0x80603d, 0xb08d5a, 0xcfae78, 0x8a4524, 0x8d8985, 0xcfccc6];
const SHOES = [0xf2f2f0, 0xe8e8e8, 0x1b1b1d, 0x2a2a2c, 0x5a4030, 0x3a4a6a, 0xc23a2a, 0x8a8a8a];
// team colours of the field (main, accent), for merch shirts, caps and scarves
const TEAMS = [[0x0fb5a6, 0xf4f4f4], [0x1d3f9a, 0xffc72c], [0xd6336c, 0x111111], [0x8bc926, 0x1b1b1b], [0x6b3fd1, 0xf0f0f0], [0xff6a13, 0x161616]];

// ---------------- proportions (metres, adult at scale 1, feet at y = 0, facing -z) ----------------
// Head about 1/7.5 of standing height: chin 1.527, crown 1.763.
const SX = 0.19, SY = 1.42, UA = 0.28;          // shoulder joint, upper-arm length (elbow at 1.14)
const GRIP = 0.36;                               // elbow to the middle of the hand
const HIPX = 0.092, HIPY = 0.92, THIGH = 0.42;   // hip joint, thigh length (knee at 0.5)
export const NECK_TOP = 1.585, HEAD_UP = 0.06;   // head centre = neck top + HEAD_UP (in head scale)
export const SHOULDER = { x: SX, y: SY, arm: UA + GRIP };
export const HEAD_R = 0.118;
const HX = 0.078, HY = 0.118, HZ = 0.098;        // head half-sizes

// ---------------- canvas textures (only made when a document exists) ----------------
const hasDoc = () => typeof document !== 'undefined';
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
let FOLD = null;
// Fabric folds: soft creases, seams and weave, tiling; used as a bump map and as cloth shading.
function foldTex() {
  if (!hasDoc()) return null;
  if (FOLD) return FOLD;
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, S, S);
  // creases: wavy, roughly horizontal, varied weight (drawn three times shifted so they tile)
  for (let i = 0; i < 14; i++) {
    const y0 = Math.random() * S, amp = 1 + Math.random() * 4, len = 30 + Math.random() * 70, x0 = Math.random() * S, w = 1.5 + Math.random() * 4;
    const tilt = (Math.random() - 0.5) * 0.6, dark = Math.random() < 0.6;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      g.beginPath();
      for (let x = 0; x <= len; x += 4) { const y = y0 + oy + tilt * x + Math.sin(x * 0.09 + i) * amp; if (!x) g.moveTo(x0 + ox + x, y); else g.lineTo(x0 + ox + x, y); }
      g.strokeStyle = dark ? 'rgba(70,70,70,.3)' : 'rgba(255,255,255,.28)'; g.lineWidth = w; g.lineCap = 'round'; g.stroke();
    }
  }
  // weave noise
  const im = g.getImageData(0, 0, S, S), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 18 + (((i >> 2) % 2) ? 4 : -4); d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
  // blur a touch so the bump is soft
  g.filter = 'blur(1px)'; g.drawImage(c, 0, 0); g.filter = 'none';
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  FOLD = t; return t;
}

// Flag designs (2 x 2 atlas) in white and grey so each fan's colour tints them into two tones.
function flagAtlas() {
  const c = canvas(128, 80), g = c.getContext('2d');
  for (let kind = 0; kind < 4; kind++) {
    const ox = (kind % 2) * 64, oy = Math.floor(kind / 2) * 40;
    g.save(); g.translate(ox, oy); g.beginPath(); g.rect(0, 0, 64, 40); g.clip();
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 40);
    g.fillStyle = '#5a5a5a';
    if (kind === 0) g.fillRect(21, 0, 22, 40);
    else if (kind === 1) g.fillRect(0, 13, 64, 14);
    else if (kind === 2) { g.beginPath(); g.moveTo(0, 40); g.lineTo(64, 0); g.lineTo(64, 40); g.fill(); }
    else for (let x = 0; x < 8; x++) for (let y = 0; y < 5; y++) if ((x + y) % 2) g.fillRect(x * 8, y * 8, 8, 8);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Home-made banners (2 x 4 atlas, full colour): bed sheets and painted boards with generic cheers, painted by
// hand (slightly uneven letters), held up between two fans in the stands.
const BANNERS = [
  ['GO GO GO!', '#f4f1ea', '#d6281e', null], ['FLAT OUT', '#1d3f9a', '#ffffff', '#ffc72c'], ['VAMOS!', '#ffd21f', '#1b1b1b', null],
  ['ALLEZ!', '#ffffff', '#1d3f9a', '#e8463c'], ['FULL SEND', '#111111', '#ff6a13', null], ['HOME RACE', '#0fb5a6', '#ffffff', null],
  ['P1 OR BUST', '#f4f1ea', '#222222', '#d6336c'], ['LATE BRAKERS', '#d6336c', '#ffffff', null],
];
let BANNER_TEX = null;
const BANNER_ARMS = { outer: [-0.56, 0.58, 2.1, 0.2], inner: [-0.4, 0.78, 2.04, -0.4] };   // az, ax, elbow, ay
function bannerAtlas() {
  if (BANNER_TEX) return BANNER_TEX;
  const W = 256, H = 64, c = canvas(W * 2, H * 4), g = c.getContext('2d');
  BANNERS.forEach(([text, bg, fg, stripe], k) => {
    const ox = (k % 2) * W, oy = Math.floor(k / 2) * H;
    g.save(); g.translate(ox, oy); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    if (stripe) { g.fillStyle = stripe; g.fillRect(0, 0, W, 7); g.fillRect(0, H - 7, W, 7); }
    // fabric: faint creases and a darker hem
    for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.04})`; g.fillRect(Math.random() * W, 0, 2 + Math.random() * 5, H); }
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, W - 3, H - 3);
    // hand-painted letters: each one a little rotated, raised or lowered
    g.fillStyle = fg; g.textBaseline = 'middle';
    let size = 40; g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
    while (g.measureText(text).width > W - 24 && size > 16) { size -= 2; g.font = `900 ${size}px Impact, "Arial Black", sans-serif`; }
    let x = (W - g.measureText(text).width) / 2;
    for (const ch of text) {
      const w = g.measureText(ch).width;
      g.save(); g.translate(x + w / 2, H / 2 + 2 + (Math.random() - 0.5) * 4); g.rotate((Math.random() - 0.5) * 0.12);
      g.fillText(ch, -w / 2, 0); g.restore();
      x += w;
    }
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  BANNER_TEX = t;
  return t;
}

// ---- face atlas: 4 x 2 cells, each the whole head wrapped round a sphere (face at u = 0.75, local -z) ----
// Cells: 0 man, 1 man with beard, 2 older man with stubble, 3 woman, 4 woman (lighter brows), 5 man in
// sunglasses, 6 woman in sunglasses, 7 child. Colour texture plus a mask: white where the fan's skin tone
// tints the texel, black for eyes, teeth, beards and sunglasses, which keep their own colour.
export const FACE = { MAN: [0, 1, 2], WOMAN: [3, 4], SUN_M: 5, SUN_W: 6, CHILD: 7 };
let ATLAS = null;
export function faceAtlas(cell = quality().level === 'low' ? 256 : 512) {
  if (!hasDoc()) return null;
  if (ATLAS && ATLAS.cell === cell) return ATLAS;
  const W = cell * 4, H = cell * 2;
  const col = canvas(W, H), msk = canvas(W, H), g = col.getContext('2d'), m = msk.getContext('2d');
  g.fillStyle = '#efe9e6'; g.fillRect(0, 0, W, H);
  m.fillStyle = '#ffffff'; m.fillRect(0, 0, W, H);
  for (let k = 0; k < 8; k++) drawFace(g, m, (k % 4) * cell, Math.floor(k / 4) * cell, cell, k);
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mask = new THREE.CanvasTexture(msk); mask.anisotropy = 4;
  ATLAS = { map, mask, cell };
  return ATLAS;
}
function drawFace(g, m, ox, oy, S, kind) {
  const k = S / 256;
  // head-local metres (x to the fan's right as seen from the front, y up) -> pixels in this cell
  const P = (X, Y) => {
    const yu = Math.max(-0.999, Math.min(0.999, Y / HY)), th = Math.acos(yu), st = Math.max(0.05, Math.sin(th));
    const xu = Math.max(-0.999, Math.min(0.999, X / HX / st));
    return [ox + (192 - Math.asin(xu) * 40.74) * k, oy + th * 81.49 * k];
  };
  const both = (fn) => { fn(g, false); fn(m, true); };
  const ell = (c, X, Y, rx, ry, rot = 0) => { const [x, y] = P(X, Y); c.beginPath(); c.ellipse(x, y, rx * 530 * k / 2, ry * 690 * k / 2, rot, 0, 7); };
  const female = kind === 3 || kind === 4 || kind === 6, child = kind === 7, older = kind === 2;
  g.save(); m.save();
  g.beginPath(); g.rect(ox, oy, S, S); g.clip(); m.beginPath(); m.rect(ox, oy, S, S); m.clip();
  // skin: faint mottling and pores
  for (let i = 0; i < 260; i++) {
    const x = ox + Math.random() * S, y = oy + Math.random() * S, r = (1 + Math.random() * 5) * k;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(200,150,140,.06)' : 'rgba(255,255,255,.07)';
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // modelling: eye sockets, under the cheekbones, beside the nose, under the lower lip, under the jaw
  const shade = (X, Y, rx, ry, a) => { g.fillStyle = `rgba(120,80,70,${a})`; ell(g, X, Y, rx, ry); g.fill(); };
  g.filter = `blur(${3 * k}px)`;
  shade(-0.031, 0.004, 0.034, 0.024, 0.22); shade(0.031, 0.004, 0.034, 0.024, 0.22);
  shade(-0.05, -0.045, 0.03, 0.05, 0.12); shade(0.05, -0.045, 0.03, 0.05, 0.12);
  shade(-0.014, -0.022, 0.012, 0.035, 0.12); shade(0.014, -0.022, 0.012, 0.035, 0.12);
  shade(0, -0.079, 0.03, 0.01, 0.18);
  g.fillStyle = 'rgba(110,70,60,.35)'; g.fillRect(ox, oy + 205 * k, S, 60 * k);              // under the chin and jaw
  g.fillStyle = 'rgba(225,110,100,.16)'; ell(g, -0.045, -0.03, 0.03, 0.025); g.fill(); ell(g, 0.045, -0.03, 0.03, 0.025); g.fill();   // cheeks
  g.fillStyle = 'rgba(255,255,255,.22)'; ell(g, 0, 0.045, 0.05, 0.03); g.fill(); ell(g, 0, -0.01, 0.008, 0.03); g.fill();           // forehead, nose bridge
  g.filter = 'none';
  // ears at the sides (u = 0.5 and 1.0)
  for (const ex of [ox + 128 * k, ox + 256 * k - 1, ox]) {
    g.fillStyle = 'rgba(190,110,100,.35)'; g.beginPath(); g.ellipse(ex, oy + 132 * k, 9 * k, 19 * k, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(120,60,50,.45)'; g.lineWidth = 2 * k; g.beginPath(); g.ellipse(ex, oy + 130 * k, 5 * k, 13 * k, 0, -1.2, 2.4); g.stroke();
  }
  // nose: nostrils and wings
  g.fillStyle = 'rgba(90,40,35,.75)'; ell(g, -0.007, -0.038, 0.007, 0.004); g.fill(); ell(g, 0.007, -0.038, 0.007, 0.004); g.fill();
  g.strokeStyle = 'rgba(120,70,60,.4)'; g.lineWidth = 1.5 * k;
  for (const s of [-1, 1]) { const [a, b] = P(s * 0.016, -0.03), [c2, d] = P(s * 0.011, -0.04); g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(a, d, c2, d); g.stroke(); }
  // smile lines
  if (!child) {
    g.strokeStyle = `rgba(120,70,60,${older ? 0.45 : 0.2})`; g.lineWidth = 1.6 * k;
    for (const s of [-1, 1]) { const [a, b] = P(s * 0.02, -0.036), [c2, d] = P(s * 0.03, -0.068); g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(c2, b, c2, d); g.stroke(); }
  }
  if (older) {   // forehead lines, crow's feet
    g.strokeStyle = 'rgba(120,70,60,.35)'; g.lineWidth = 1.4 * k;
    for (const y of [0.04, 0.05, 0.06]) { const [a, b] = P(-0.035, y), [c2] = P(0.035, y); g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo((a + c2) / 2, b - 3 * k, c2, b); g.stroke(); }
    for (const s of [-1, 1]) for (const dy of [-0.004, 0.004]) { const [a, b] = P(s * 0.047, 0.002), [c2, d] = P(s * 0.056, 0.002 + dy * 2); g.beginPath(); g.moveTo(a, b); g.lineTo(c2, d); g.stroke(); }
  }
  // stubble / beard: hair-coloured and unaffected by skin tone
  if (kind === 2 || kind === 0) {
    const a = kind === 2 ? 0.28 : 0.1;
    for (let i = 0; i < 1600 * k; i++) {
      const X = (Math.random() - 0.5) * 0.12, Y = -0.04 - Math.random() * 0.075;
      if (Math.abs(X) > 0.055 - (Y + 0.04) * 0.25 || (Y > -0.075 && Y < -0.05 && Math.abs(X) < 0.026)) continue;
      const [x, y] = P(X, Y); g.fillStyle = `rgba(50,40,35,${a})`; g.fillRect(x, y, 1.2 * k, 1.2 * k);
    }
  }
  if (kind === 1) {
    const beard = (c, isMask) => {
      c.fillStyle = isMask ? '#000' : '#2a1d15';
      c.beginPath();
      const pts = [[-0.058, -0.02], [-0.05, -0.07], [-0.03, -0.1], [0, -0.112], [0.03, -0.1], [0.05, -0.07], [0.058, -0.02], [0.045, -0.03], [0.03, -0.058], [0.02, -0.05], [0.026, -0.046],
        [0.012, -0.043], [0, -0.045], [-0.012, -0.043], [-0.026, -0.046], [-0.02, -0.05], [-0.03, -0.058], [-0.045, -0.03]];
      pts.forEach(([X, Y], i) => { const [x, y] = P(X, Y); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.closePath(); c.fill();
      // mouth gap in the beard
      c.fillStyle = isMask ? '#fff' : '#efe9e6'; ell(c, 0, -0.061, 0.03, 0.009); c.fill();
    };
    both(beard);
    for (let i = 0; i < 900 * k; i++) { const [x, y] = P((Math.random() - 0.5) * 0.11, -0.05 - Math.random() * 0.06); g.fillStyle = 'rgba(90,70,55,.25)'; g.fillRect(x, y, 1.4 * k, 2.4 * k); }
  }
  // lips
  const lip = female ? 'rgba(178,72,82,.85)' : child ? 'rgba(205,120,115,.7)' : 'rgba(170,100,95,.65)';
  g.fillStyle = lip;
  ell(g, 0, -0.058, female ? 0.042 : 0.044, 0.008); g.fill();
  ell(g, 0, -0.066, female ? 0.034 : 0.032, female ? 0.011 : 0.009); g.fill();
  const smiling = kind === 3 || kind === 7 || kind === 0;
  if (smiling) {   // a smile showing the top teeth (mask black: teeth stay white)
    const half = (c, X, Y, rx, ry) => { const [x, y] = P(X, Y); c.beginPath(); c.ellipse(x, y, rx * 265 * k, ry * 345 * k, 0, 0, Math.PI); };
    both((c, isMask) => { c.fillStyle = isMask ? '#000' : '#3a1414'; half(c, 0, -0.06, 0.034, 0.011); c.fill(); });
    both((c, isMask) => { c.fillStyle = isMask ? '#000' : '#f1ece4'; half(c, 0, -0.0602, 0.029, 0.0045); c.fill(); });
  } else {
    g.strokeStyle = 'rgba(70,30,30,.8)'; g.lineWidth = 1.6 * k; const [a, b] = P(-0.022, -0.061), [c2] = P(0.022, -0.061); g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo((a + c2) / 2, b + 2 * k, c2, b); g.stroke();
  }
  // eyes
  const sun = kind === 5 || kind === 6;
  if (!sun) {
    const iris = ['#4a2e1c', '#2e1d12', '#5a7a96', '#4f6b3a', '#6b4a2a'][Math.floor(Math.random() * 5)];
    for (const s of [-1, 1]) {
      const X = s * 0.031, Y = 0.002, w = child ? 0.028 : 0.026, h = child ? 0.013 : 0.011;
      both((c, isMask) => { c.fillStyle = isMask ? '#000' : '#e9e4dc'; ell(c, X, Y, w, h); c.fill(); });
      both((c, isMask) => { c.fillStyle = isMask ? '#000' : iris; ell(c, X, Y, 0.0115, 0.0115); c.fill(); });
      both((c, isMask) => { c.fillStyle = isMask ? '#000' : '#0b0806'; ell(c, X, Y, 0.0055, 0.0055); c.fill(); });
      both((c, isMask) => { c.fillStyle = isMask ? '#000' : '#ffffff'; ell(c, X + 0.003, Y + 0.003, 0.003, 0.003); c.fill(); });
      // upper lid line and crease, lower lid
      const [a, b] = P(X - s * w / 2, Y), [c2, d] = P(X + s * w / 2, Y), [e, f] = P(X, Y + h * 0.75);
      g.strokeStyle = female ? 'rgba(20,10,8,.95)' : 'rgba(40,22,18,.85)'; g.lineWidth = (female ? 2.6 : 1.8) * k;
      g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(e, f - 3 * k, c2, d); g.stroke();
      g.strokeStyle = 'rgba(110,60,50,.35)'; g.lineWidth = 1.4 * k; g.beginPath(); g.moveTo(a, b - 4 * k); g.quadraticCurveTo(e, f - 8 * k, c2, d - 4 * k); g.stroke();
      g.strokeStyle = 'rgba(120,70,60,.3)'; g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(e, b + 6 * k, c2, d); g.stroke();
      if (female) { g.strokeStyle = 'rgba(120,70,90,.25)'; g.lineWidth = 4 * k; g.beginPath(); g.moveTo(a, b - 3 * k); g.quadraticCurveTo(e, f - 7 * k, c2, d - 3 * k); g.stroke(); }
    }
  }
  // brows (tinted by skin so they read darker on every tone)
  g.strokeStyle = female ? 'rgba(70,45,35,.85)' : kind === 4 ? 'rgba(140,100,70,.8)' : 'rgba(55,35,25,.9)';
  g.lineWidth = (female ? 2.6 : 4.2) * k; g.lineCap = 'round';
  for (const s of [-1, 1]) {
    const [a, b] = P(s * 0.016, 0.019), [c2, d] = P(s * 0.032, female ? 0.027 : 0.024), [e, f] = P(s * 0.047, 0.018);
    g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(c2, d - 3 * k, e, f); g.stroke();
  }
  if (sun) {
    both((c, isMask) => {
      for (const s of [-1, 1]) { c.fillStyle = isMask ? '#000' : '#0d0f12'; ell(c, s * 0.031, 0.0, 0.036, 0.024); c.fill(); }
      c.fillStyle = isMask ? '#000' : '#1a1b1e';
      const [a, b] = P(-0.012, 0.006), [c2] = P(0.012, 0.006); c.fillRect(a, b - 1.5 * k, c2 - a, 3 * k);
      for (const s of [-1, 1]) { const [x0, y0] = P(s * 0.05, 0.006); const ex = s > 0 ? ox + 128 * k : ox + 256 * k; c.fillRect(Math.min(x0, ex), y0 - 1.5 * k, Math.abs(ex - x0), 3 * k); }
    });
    g.fillStyle = 'rgba(170,190,220,.35)'; for (const s of [-1, 1]) { ell(g, s * 0.027, 0.008, 0.014, 0.006); g.fill(); }
  }
  g.restore(); m.restore();
}
// Old single-face API: a canvas texture for one cell (kept for anything still calling it).
export function faceTex(style = 0) {
  const a = faceAtlas(); if (!a) return null;
  return a.map;
}

// ---------------- geometry helpers ----------------
// Each body vertex carries aV = (part, rig, variant):
//   part 0 shirt, 1 trousers, 2 skin, 3 accessory (scarf), 4 shoes, 5 forearm (sleeve or skin), 6 inner shirt,
//        7 darker shirt (pocket, collar), 8 shin (trousers, or skin under shorts), 9 lower upper arm (sleeve or
//        skin), 10 hand, 11 belt, 12 hair (far mesh), 13 face (far mesh), 14 white trim
//   rig  0 body, 1 left upper arm, 2 right upper arm, 3 thigh, 4 shin + shoe, 5 left forearm + hand,
//        6 right forearm + hand, 7 head (far mesh)
//   variant 0 always; 1 jacket, 2 hoodie, 4 scarf (bits of the fan's mask)
function tag(geo, part, rig, variant, tileU = 2, tileV = 1) {
  if (geo.index === null) geo = mergeIdx(geo);
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = part; a[i * 3 + 1] = rig; a[i * 3 + 2] = variant; }
  geo.setAttribute('aV', new THREE.BufferAttribute(a, 3));
  const uv = geo.attributes.uv;
  if (uv) for (let i = 0; i < n; i++) uv.setXY(i, uv.getX(i) * tileU, uv.getY(i) * tileV);
  else geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return geo;
}
function mergeIdx(g) { const n = g.attributes.position.count; const idx = []; for (let i = 0; i < n; i++) idx.push(i); g.setIndex(idx); return g; }
function merge(geos, names) {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
  const out = new THREE.BufferGeometry(), idx = new Uint32Array(ni);
  for (const name of names) {
    const size = geos[0].attributes[name].itemSize, a = new Float32Array(nv * size); let o = 0;
    for (const g of geos) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  let ov = 0, oi = 0;
  for (const g of geos) { for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + ov; ov += g.attributes.position.count; oi += g.index.count; }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
const V2 = (r, y) => new THREE.Vector2(Math.max(0.0005, r), y);
// lathe from a top-down list of [radius, y]; zs squashes front-to-back; phi range for partial shells
function lathe(prof, seg, zs = 1, x = 0, z = 0, phiStart = 0, phiLen = Math.PI * 2) {
  const g = new THREE.LatheGeometry(prof.slice().reverse().map(([r, y]) => V2(r, y)), seg, phiStart, phiLen);
  g.scale(1, 1, zs); g.translate(x, 0, z);
  return g;
}
function ellipsoid(rx, ry, rz, ws, hs, x, y, z) { return new THREE.SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(x, y, z); }
function sculpt(g, fn) {
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}

// Level of detail by graphics level (people.js): 0 full (high, medium), 1 mid (low).
export const crowdLod = () => ({ low: 1, medium: 0, high: 0 })[quality().level] ?? 0;
// The body at a level of detail: 0 full, 1 mid, 2 far (one merged mesh with a head and a hair cap).
const BODY_CACHE = new Map();
export function personGeometry(lod = crowdLod()) {
  if (BODY_CACHE.has(lod)) return BODY_CACHE.get(lod);
  const g = buildBody(lod);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 1.7);
  BODY_CACHE.set(lod, g);
  return g;
}
function buildBody(lod) {
  const full = lod === 0, far = lod === 2;
  const seg = [10, 5, 4][lod], lim = [6, 5, 3][lod];
  const P = [];
  // pelvis and torso: hips, waist, ribcage, chest and sloping shoulders, oval in section
  const torsoZ = (v) => {
    const y = v.y;
    const zs = y < 1.0 ? 0.62 : 0.6 + 0.04 * Math.max(0, 1.3 - y);
    v.z *= zs / 0.62;
    if (v.z < 0 && y > 1.18 && y < 1.4) v.z *= 1 + 0.12 * Math.sin((y - 1.18) / 0.22 * Math.PI);   // chest
    if (v.z > 0 && y > 1.25 && y < 1.44) v.z *= 1 + 0.06 * Math.sin((y - 1.25) / 0.19 * Math.PI);  // shoulder blades
  };
  const pelvis = [[0.155, 1.03], [0.163, 0.99], [0.163, 0.93], [0.135, 0.885], [0.07, 0.85], [0.0, 0.845]];
  const torso = [[0.0, 1.5], [0.062, 1.496], [0.1, 1.476], [0.148, 1.442], [0.168, 1.405], [0.174, 1.35], [0.172, 1.29], [0.161, 1.22], [0.149, 1.13], [0.145, 1.06], [0.151, 0.99]];
  P.push(tag(sculpt(lathe(far ? [pelvis[0], pelvis[2], pelvis[5]] : full ? pelvis : [pelvis[0], pelvis[2], pelvis[4], pelvis[5]], seg, 0.62), torsoZ), 1, 0, 0));
  P.push(tag(sculpt(lathe(far ? [torso[0], torso[3], torso[6], torso[10]] : full ? torso : [0, 2, 3, 5, 7, 10].map((i) => torso[i]), seg, 0.62), torsoZ), 0, 0, 0, 3, 2));
  if (full) P.push(tag(sculpt(lathe([[0.157, 1.015], [0.159, 0.99]], seg, 0.62), torsoZ), 11, 0, 0));          // belt
  // neck
  P.push(tag(lathe([[0.056, 1.6], [0.058, 1.52], [0.066, 1.46]], lim, 0.92, 0, 0.008), 2, 0, 0));
  for (const s of [-1, 1]) {
    const ua = s < 0 ? 1 : 2, fa = s < 0 ? 5 : 6, x = s * SX;
    // legs: thigh, knee, calf and ankle, then a shoe
    const thigh = [[0.088, 0.97], [0.086, 0.88], [0.076, 0.74], [0.062, 0.6], [0.054, 0.5]];
    P.push(tag(lathe(far ? [thigh[0], thigh[4]] : full ? thigh : [thigh[0], thigh[2], thigh[4]], lim, 0.95, s * HIPX), 1, 3, 0));
    const shin = [[0.054, 0.515], [0.056, 0.43], [0.054, 0.35], [0.041, 0.22], [0.033, 0.12], [0.036, 0.05]];
    P.push(tag(lathe(far ? [shin[0], shin[5]] : full ? shin : [shin[0], shin[2], shin[5]], lim, 0.95, s * HIPX), 8, 4, 0));
    if (!far) P.push(tag(sculpt(ellipsoid(0.048, 0.05, 0.128, lim, full ? 4 : 2, s * HIPX, 0.045, -0.045), (v) => { v.y = Math.max(0, v.y); if (v.z < -0.1) v.y = Math.min(v.y, 0.06); }), 4, 4, 0));
    // arm: shoulder cap, upper arm (sleeve over the top half), elbow, forearm, hand
    if (far) {
      P.push(tag(lathe([[0.055, 1.44], [0.045, 1.15]], 3, 1, x), 0, ua, 0));
      P.push(tag(lathe([[0.043, 1.15], [0.03, 0.8]], 3, 1, x), 5, fa, 0));
      continue;
    }
    if (full) P.push(tag(ellipsoid(0.056, 0.05, 0.058, lim + 1, 4, x - s * 0.008, SY - 0.012, 0), 0, ua, 0));
    P.push(tag(lathe([[0.054, 1.42], [0.054, 1.36], [0.051, 1.3]], lim, 1, x), 0, ua, 0));
    P.push(tag(lathe([[0.0525, 1.305], [0.048, 1.22], [0.043, 1.15]], lim, 1, x), 9, ua, 0));
    if (full) P.push(tag(ellipsoid(0.042, 0.04, 0.042, 6, 3, x, 1.14, 0), 5, fa, 0));
    P.push(tag(lathe(full ? [[0.043, 1.15], [0.046, 1.08], [0.04, 1.0], [0.032, 0.9], [0.028, 0.86]] : [[0.044, 1.15], [0.038, 1.0], [0.028, 0.86]], lim, 1, x), 5, fa, 0));
    // hand: palm and fingers slightly curled, the thumb toward the front
    P.push(tag(ellipsoid(0.017, 0.047, 0.036, lim, full ? 4 : 2, x + s * 0.004, 0.815, -0.004), 10, fa, 0));
    if (full) {
      P.push(tag(ellipsoid(0.014, 0.038, 0.031, 5, 3, x + s * 0.007, 0.75, -0.01), 10, fa, 0));
      P.push(tag(ellipsoid(0.011, 0.028, 0.012, 5, 3, x - s * 0.005, 0.81, -0.036), 10, fa, 0));
    }
  }
  if (far) {
    // head and hair cap for distant fans
    P.push(tag(ellipsoid(HX, HY, HZ, 4, 3, 0, NECK_TOP + HEAD_UP, 0), 13, 7, 0));
    P.push(tag(new THREE.SphereGeometry(1, 4, 1, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(HX * 1.08, HY * 1.04, HZ * 1.08).translate(0, NECK_TOP + HEAD_UP + 0.008, 0.004), 12, 7, 0));
    return merge(P, ['position', 'normal', 'uv', 'aV']);
  }
  // jacket: open front showing the shirt, a hem, a collar
  P.push(tag(sculpt(lathe([[0.177, 1.36], [0.168, 1.25], [0.157, 1.13], [0.156, 1.0], [0.163, 0.95]], full ? 3 : 2, 0.62, 0, 0, Math.PI - 0.17, 0.34), (v) => { torsoZ(v); v.z -= 0.006; }), 6, 0, 1));
  if (full) P.push(tag(sculpt(lathe([[0.158, 1.04], [0.164, 0.94]], seg, 0.62), (v) => { torsoZ(v); v.x *= 1.03; v.z *= 1.03; }), 0, 0, 1));
  if (full) P.push(tag(new THREE.TorusGeometry(0.075, 0.02, 3, 8).rotateX(Math.PI / 2).scale(1.2, 1, 1).translate(0, 1.49, 0.006), 7, 0, 1));
  // hoodie: hood bunched behind the neck, a front pocket, drawstrings
  P.push(tag(new THREE.SphereGeometry(0.12, full ? 8 : 4, full ? 4 : 2, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.08, 0.75, 0.85).translate(0, 1.46, 0.085), 0, 0, 2));
  if (full) P.push(tag(sculpt(lathe([[0.152, 1.14], [0.149, 1.03]], 4, 0.62, 0, 0, Math.PI - 0.5, 1.0), (v) => { torsoZ(v); v.z -= 0.008; }), 7, 0, 2));
  if (full) for (const s of [-1, 1]) P.push(tag(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 3).translate(s * 0.03, 1.38, -0.112), 14, 0, 2));
  // scarf round the neck, two tails down the front
  P.push(tag(new THREE.TorusGeometry(0.072, 0.03, full ? 4 : 3, full ? 8 : 5).rotateX(Math.PI / 2).scale(1.1, 1, 1).translate(0, 1.5, 0.004), 3, 0, 4));
  P.push(tag(new THREE.BoxGeometry(0.05, 0.26, 0.012).rotateX(-0.12).translate(-0.035, 1.35, -0.122), 3, 0, 4));
  if (full) P.push(tag(new THREE.BoxGeometry(0.05, 0.2, 0.012).rotateX(-0.14).translate(0.04, 1.38, -0.126), 3, 0, 4));
  return merge(P, ['position', 'normal', 'uv', 'aV']);
}

// ---------------- shared shader code ----------------
// Up to four cars the fans react to: (x, z, cheer weight, present). Shared by every crowd and people.js.
const CARS = { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) };
// After dark (0 day .. 1 night): a floodlight fill on every fan and trackside person, so the stands read as a
// lit mass from the track and faces read close up. Zero by day; one multiply-add in the fragment shader.
const NIGHT = { value: 0 };
export function setCrowdNight(k) { NIGHT.value = Math.min(1, Math.max(0, k || 0)); }
// cars: array of car states (x, z, laps, s, player, finished). Picks the leader and the player (fans stand
// and cheer as they go by) and the two cars nearest the player (heads follow them). No allocation.
// cheering needs a car at speed (not the grid in the menu); heads follow any car
const go = (c) => Math.min(1, Math.max(0, (Math.abs(c.v || 0) - 8) / 25));
export function setCrowdCars(cars) {
  const U = CARS.value;
  for (const u of U) u.set(0, 0, 0, 0);
  if (!cars || !cars.length) return;
  let lead = -1, best = -Infinity, pl = -1;
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i]; if (!c) continue;
    const p = (c.finished ? 1e9 : 0) + (c.laps || 0) * 1e6 + (c.s || 0);
    if (p > best) { best = p; lead = i; }
    if (c.player) pl = i;
  }
  let k = 0;
  if (lead >= 0) U[k++].set(cars[lead].x, cars[lead].z, go(cars[lead]), 1);
  if (pl >= 0 && pl !== lead) U[k++].set(cars[pl].x, cars[pl].z, 0.9 * go(cars[pl]), 1);
  const ref = cars[pl >= 0 ? pl : Math.max(0, lead)];
  for (let n = 0; n < 2 && k < 4; n++) {
    let bi = -1, bd = Infinity;
    for (let i = 0; i < cars.length; i++) {
      if (i === lead || i === pl || !cars[i]) continue;
      if (n === 1 && U[k - 1].x === cars[i].x && U[k - 1].y === cars[i].z) continue;
      const d = (cars[i].x - ref.x) ** 2 + (cars[i].z - ref.z) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi >= 0) U[k++].set(cars[bi].x, cars[bi].z, 0.25 * go(cars[bi]), 1);
  }
}

// Every animated person part: car reactions, excitement, the shared hop, idle look-around.
const PRELUDE = `
  float ph = aPhase;
  vec3 ipos = instanceMatrix[3].xyz;
  float near = 0.0; vec2 lookW = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 c = uCars[i];
    vec2 d = c.xy - ipos.xz; float L = length(d) + 0.01;
    near = max(near, c.z * c.w * smoothstep(70.0, 18.0, L));
    lookW += d / L * (c.w / (1.0 + L * L * 0.0018));
  }
  near *= 1.0 - uCalm;
  float exc = max(uExcite, near);
  float isc = max(0.2, length(instanceMatrix[1].xyz));
  float rate = 5.0 + mod(ph * 7.0, 3.0);
  float hop = max(0.0, sin(uTime * rate + ph)) * (0.03 + 0.28 * exc) * step(0.35, fract(ph * 3.1) + exc * 0.8) * (1.0 - uCalm) / isc;
  vec2 ldir = vec2(dot(lookW, normalize(instanceMatrix[0].xz)), dot(lookW, normalize(instanceMatrix[2].xz)));
  float idle = 0.32 * sin(uTime * 0.21 + ph * 5.0) + 0.16 * sin(uTime * 0.57 + ph * 3.0);
  float look = mix(idle, clamp(atan(ldir.x, -ldir.y), -1.25, 1.25), smoothstep(0.04, 0.22, length(ldir)));
`;
const COMMON_DECL = `uniform float uTime; uniform float uExcite; uniform float uRain; uniform float uCalm; uniform vec4 uCars[4];
  attribute float aPhase;
  vec2 rot2(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  vec3 unpackHex(float h){ float r = floor((h + 0.5) / 65536.0); float g = floor((h + 0.5 - r * 65536.0) / 256.0); float b = h - r * 65536.0 - g * 256.0; return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
  vec3 unpackAng3(float p){ float a = floor((p + 0.5) / 40000.0); float r = p - a * 40000.0; float b = floor((r + 0.5) / 200.0); return vec3(a, b, r - b * 200.0) * 0.04 - 4.0; }`;
const q40 = (a) => Math.round((Math.max(-3.96, Math.min(3.96, a)) + 4) * 25);
// three arm angles (ax, elbow, ay) in one float, 0.04 rad steps
export const packAng = (ax, eb, ay = 0) => q40(ax) * 40000 + q40(eb) * 200 + q40(ay);

// Patch a standard material: shared uniforms and the prelude, extra declarations, code before the normal
// transform (pre) and after begin_vertex (body), and optional fragment code.
let keySeq = 0;
function animated(mat, uniforms, body = '', { decl = '', pre = '', frag = null, vertAfter = '' } = {}) {
  const key = 'apex-crowd2-' + (keySeq++);
  if (!uniforms.uCalm) uniforms.uCalm = { value: 0 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uExcite = uniforms.uExcite; sh.uniforms.uRain = uniforms.uRain;
    sh.uniforms.uCalm = uniforms.uCalm; sh.uniforms.uCars = CARS;
    sh.uniforms.uNight = NIGHT;
    sh.fragmentShader = 'uniform float uNight;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.96, 0.9) * (0.34 * uNight);');
    if (frag?.uniforms) Object.assign(sh.uniforms, frag.uniforms);
    sh.vertexShader = COMMON_DECL + '\n' + decl + '\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + PRELUDE + '\n' + pre)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
       ${body}
       transformed.y += hop;`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + vertAfter);
    if (frag) {
      sh.fragmentShader = frag.decl + '\n' + sh.fragmentShader;
      if (frag.replace) for (const [a, b] of frag.replace) sh.fragmentShader = sh.fragmentShader.split(a).join(b);
      if (frag.body) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + frag.body);
    }
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}
const SEAT = (seated, exAt) => `
  float seatK = ${seated} > 1.5 ? 1.0 : ${seated} * (1.0 - smoothstep(${exAt}, ${exAt} + 0.2, exc));
  float sa = 1.5708 * seatK;
  float drop = ${THIGH.toFixed(3)} * (1.0 - cos(sa));
  float sway = 0.01 * sin(uTime * 0.8 + ph * 2.0) * (1.0 - seatK) * (1.0 - uCalm * 0.5);`;

// Body shader. Per-instance attributes:
//   aStyle = (pose, waveSide (-1 left / 1 right arm active), seated (0 standing, 1 seated, 2 always seated),
//             flags: 1 long sleeves, 2 shorts, 4 team-merch print, 8 hi-vis stripes, 16 overall stripes)
//   aMisc  = (umbrella threshold, poncho threshold, variant mask, excite threshold)  thresholds > 1 = never
//   aCols  = (shirt, trousers, skin, accessory) colours as 0xRRGGBB
//   aArm   = (left az, right az, packAng(left ax, elbow, ay), packAng(right ax, elbow, ay)) for pose 4
//   aBuild = (female 0..1, build 0 slim .. 1 heavy, hair colour, shoe colour)
// Poses: 0 relaxed (arms up when excited), 1 waving, 2 holding a flag up, 3 child on shoulders, 4 arms from
//        aArm (marshals, crews), 5 holding a camera to the eye, 6 clapping, 7 arms folded, 8 filming on a phone.
export function personMaterial(uniforms) {
  const decl = `attribute vec3 aV; attribute vec4 aStyle, aMisc, aCols, aArm, aBuild;
    varying vec3 vPartCol; varying vec3 vAcc; varying vec3 vLoc; varying float vPart; varying float vPrint; varying float vCloth;
    float gAz, gAx, gEb, gAy, gArmS, gFore, gShift, gSa, gTw, gLook, gLegX; float gRig;
    vec3 bodyXf(vec3 p, float P, float yo) {
      if (gArmS != 0.0) {
        p.x += gArmS * gShift * P;
        vec3 sh = vec3(gArmS * (${SX} + gShift), ${SY}, 0.0);
        vec3 el = sh - vec3(0.0, ${UA}, 0.0);
        if (gFore > 0.5) { p -= el * P; p.yz = rot2(p.yz, gEb); p += el * P; }
        p -= sh * P; p.yz = rot2(p.yz, gAx); p.xy = rot2(p.xy, gAz * gArmS); p.xz = rot2(p.xz, gAy * gArmS); p += sh * P;
      }
      if (gRig > 2.5 && gRig < 4.5) {
        p.x += sign(p.x) * gLegX * P;
        if (gRig < 3.5) { p.y -= ${HIPY} * P; p.yz = rot2(p.yz, gSa); p.y += ${HIPY} * P; }
        else { p.y += ${THIGH} * (1.0 - cos(gSa)) * P; p.z -= ${THIGH} * sin(gSa) * P; }
      } else if (gRig > 6.5) {
        p.y -= ${(NECK_TOP + HEAD_UP).toFixed(3)} * P; p.xz = rot2(p.xz, gLook); p.y += ${(NECK_TOP + HEAD_UP).toFixed(3)} * P;
      } else {
        float w = gArmS != 0.0 ? 1.0 : smoothstep(0.98, 1.32, yo);
        p.xz = rot2(p.xz, gTw * w);
      }
      return p;
    }`;
  const pre = `
    float part = aV.x, rig = aV.y, vv = aV.z;
    float en = vv < 0.5 ? 1.0 : mod(floor(aMisc.z / vv + 0.01), 2.0);
    float pon = step(aMisc.y, uRain);
    float umb = smoothstep(aMisc.x, aMisc.x + 0.06, uRain);
    float fl = aStyle.w;
    float longS = mod(fl, 2.0), shorts = mod(floor(fl / 2.0 + 0.01), 2.0);
    float prt = mod(floor(fl / 4.0 + 0.01), 2.0) + 2.0 * mod(floor(fl / 8.0 + 0.01), 2.0) + 3.0 * mod(floor(fl / 16.0 + 0.01), 2.0);
    ${SEAT('aStyle.z', 'aMisc.w')}
    float fem = aBuild.x, bld = aBuild.y;
    gRig = rig;
    gShift = ${SX} * (-0.07 * fem + 0.05 * bld);
    gLegX = ${HIPX} * (0.06 * fem + 0.08 * bld) + (aStyle.z > 1.5 ? 0.075 : 0.0);
    gSa = sa; gLook = look;
    float pose = aStyle.x;
    gTw = (pose > 1.5 && pose < 2.5) || umb > 0.01 || pose > 3.5 && pose < 5.5 ? 0.0 : look * 0.28;
    // arm angles: az raises the arm out to the side (0 hanging, ~2.8 straight up), ax swings it forward,
    // eb bends the elbow (forearm forward)
    gArmS = rig > 0.5 && rig < 2.5 ? (rig < 1.5 ? -1.0 : 1.0) : (rig > 4.5 && rig < 6.5 ? (rig < 5.5 ? -1.0 : 1.0) : 0.0);
    gFore = step(4.5, rig) * step(rig, 6.5);
    gAz = 0.0; gAx = 0.0; gEb = 0.0; gAy = 0.0;
    if (gArmS != 0.0) {
      float s = gArmS, t = uTime;
      float act = step(0.0, s * aStyle.y);
      float fan = smoothstep(aMisc.w, aMisc.w + 0.15, exc);
      float az = 0.08 + 0.025 * sin(t * 1.3 + ph) + 0.03 * fem, ax = 0.06 + 0.03 * sin(t * 0.9 + ph + s), eb = 0.2 + 0.06 * sin(t * 1.1 + ph), ay = 0.0;
      if (pose > 0.5 && pose < 1.5) {
        az = mix(az, 2.35, act); ax = mix(ax, 0.3, act); eb = mix(eb, 0.55 + 0.45 * sin(t * (5.0 + mod(ph, 2.0)) + ph), act);
      } else if (pose > 2.5 && pose < 3.5) {
        az = 2.45 + sin(t * 4.0 + ph + s * 1.3) * 0.3; eb = 0.5; fan = 0.0;
      } else if (pose > 3.5 && pose < 4.5) {
        az = s < 0.0 ? aArm.x : aArm.y; vec3 xb = unpackAng3(s < 0.0 ? aArm.z : aArm.w); ax = xb.x; eb = xb.y; ay = xb.z; fan = 0.0;
      } else if (pose > 4.5 && pose < 5.5) {
        az = s < 0.0 ? -1.01 : 0.42; ax = s < 0.0 ? 1.24 : 0.96; eb = s < 0.0 ? 1.77 : 2.31; ay = s < 0.0 ? -1.11 : -0.23; fan = 0.0;
      } else if (pose > 5.5 && pose < 6.5) {
        float cl = smoothstep(0.12, 0.4, exc);
        float clap = abs(sin(t * 6.5 + ph));
        az = mix(az, 0.45, cl); ax = mix(ax, 0.25, cl); eb = mix(eb, 1.79, cl); ay = mix(ay, -0.3 - 0.24 * clap, cl);
      } else if (pose > 6.5 && pose < 7.5) {
        az = 0.05; ax = 0.15; eb = s < 0.0 ? 1.45 : 1.62; ay = -1.0;
      } else if (pose > 7.5) {
        az = mix(az, 0.55, act); ax = mix(ax, 1.24, act); eb = mix(eb, 1.45, act); ay = mix(ay, -0.02, act);
      }
      // cheering: both arms up, fists pumping (the flag arm keeps the flag)
      float cz = 2.7 + 0.14 * sin(t * 6.0 + ph + s), cb = 0.3 + 0.35 * max(0.0, sin(t * 6.0 + ph + s));
      if (pose > 1.5 && pose < 2.5) fan *= 1.0 - act;
      az = mix(az, cz, fan); ax = mix(ax, 0.12, fan); eb = mix(eb, cb, fan); ay = mix(ay, 0.0, fan);
      if (pose > 1.5 && pose < 2.5) { az = mix(az, 2.4 + 0.08 * sin(t * 3.0 + ph), act); ax = mix(ax, 0.0, act); eb = mix(eb, 0.15, act); ay = mix(ay, 0.0, act); }
      // an open umbrella is held in the active hand in front of the chest
      az = mix(az, -0.39, umb * act); ax = mix(ax, -0.14, umb * act); eb = mix(eb, 1.67, umb * act); ay = mix(ay, -0.15, umb * act);
      gAz = az; gAx = ax; gEb = eb; gAy = ay;
    }
    float yo = position.y;
    objectNormal = bodyXf(objectNormal, 0.0, yo);
    // colours (a poncho covers the shirt, sleeves and thighs)
    float pk = fract(ph * 3.7);
    vec3 pc = pk < 0.35 ? vec3(0.95, 0.78, 0.12) : pk < 0.6 ? vec3(0.82, 0.86, 0.9) : pk < 0.8 ? vec3(0.8, 0.12, 0.1) : vec3(0.12, 0.3, 0.75);
    pc = pow(pc, vec3(2.2));
    vec3 cShirt = unpackHex(aCols.x), cPants = unpackHex(aCols.y), cSkin = unpackHex(aCols.z), cAcc = unpackHex(aCols.w);
    vec3 shirt = mix(cShirt, pc, pon);
    vec3 col = shirt;
    float cloth = 1.0;
    if (part > 0.5 && part < 1.5) col = mix(cPants, pc, pon * step(2.5, rig) * step(rig, 3.5));
    else if (part > 1.5 && part < 2.5) { col = cSkin; cloth = 0.0; }
    else if (part > 2.5 && part < 3.5) col = cAcc;
    else if (part > 3.5 && part < 4.5) col = unpackHex(aBuild.w);
    else if (part > 4.5 && part < 5.5) { float sl = max(longS, pon); col = mix(cSkin, shirt, sl); cloth = sl; }
    else if (part > 5.5 && part < 6.5) col = mix(cAcc, pc, pon);
    else if (part > 6.5 && part < 7.5) col = shirt * 0.72;
    else if (part > 7.5 && part < 8.5) { col = mix(cPants, cSkin, shorts); cloth = 1.0 - shorts; }
    else if (part > 8.5 && part < 9.5) { float sl = max(max(longS, pon), step(0.5, mod(floor(aMisc.z + 0.01), 4.0))); col = mix(cSkin, shirt, sl); cloth = sl; }
    else if (part > 9.5 && part < 10.5) { col = cSkin; cloth = 0.0; }
    else if (part > 10.5 && part < 11.5) col = vec3(0.025);
    else if (part > 11.5 && part < 12.5) { col = unpackHex(aBuild.z); cloth = 0.0; }
    else if (part > 12.5 && part < 13.5) { col = cSkin; cloth = 0.0; }
    else if (part > 13.5) col = vec3(0.8);
    vPartCol = col; vAcc = cAcc; vLoc = position; vPart = part; vPrint = prt * (1.0 - pon); vCloth = cloth;`;
  const body = `
    {
      vec3 p = transformed;
      // build: wider hips for women, broader shoulders and a belly for heavier builds, breathing
      if (rig < 0.5 && part < 11.5) {
        float y = p.y;
        float hipW = 1.0 + 0.07 * fem + 0.1 * bld, shW = 1.0 - 0.08 * fem + 0.07 * bld;
        p.x *= mix(hipW, shW, smoothstep(1.02, 1.36, y)) * (1.0 - 0.05 * fem * exp(-pow((y - 1.1) / 0.07, 2.0)));
        float front = smoothstep(0.0, 0.07, -p.z);
        p.z -= 0.032 * fem * exp(-pow((y - 1.27) / 0.06, 2.0)) * front * exp(-pow((abs(p.x) - 0.07) / 0.06, 2.0));
        p.z -= 0.07 * bld * exp(-pow((y - 1.1) / 0.12, 2.0)) * front;
        p.z *= 1.0 + (0.018 * sin(uTime * 1.7 + ph)) * exp(-pow((y - 1.27) / 0.12, 2.0));
        if (pon > 0.5 && part < 7.5) p.xz *= 1.12;
      }
      transformed = bodyXf(p, 1.0, yo);
    }
    transformed.x += sway * transformed.y;
    transformed.y -= drop;
    if (en < 0.5) transformed = vec3(0.0, 1.2, 0.0);`;
  const frag = {
    decl: 'varying vec3 vPartCol; varying vec3 vAcc; varying vec3 vLoc; varying float vPart; varying float vPrint; varying float vCloth;',
    replace: [['bumpScale *', 'bumpScale * vCloth *']],
    body: `
      vec3 c = vPartCol;
      if (vPrint > 0.5 && vCloth > 0.5) {
        vec3 L = vLoc;
        float torso = step(vPart, 0.5) + step(abs(vPart - 7.0), 0.5);
        if (vPrint < 1.5) {
          // team merch: contrasting yoke and chest band, a small badge
          float yoke = step(1.385, L.y) * torso, band = step(1.24, L.y) * step(L.y, 1.29) * torso;
          float badge = step(0.035, L.x) * step(L.x, 0.085) * step(1.3, L.y) * step(L.y, 1.355) * step(L.z, -0.05) * torso;
          c = mix(c, vAcc, max(yoke, band)); c = mix(c, vec3(0.85), badge);
        } else if (vPrint < 2.5) {
          // hi-vis overalls: silver reflective bands round the body, arms and legs
          float s = torso * (step(abs(L.y - 1.08), 0.022) + step(abs(L.y - 1.2), 0.022));
          s += step(abs(vPart - 8.0), 0.5) * step(abs(L.y - 0.3), 0.022) + step(abs(vPart - 5.0), 0.5) * step(abs(L.y - 0.98), 0.02);
          c = mix(c, vec3(0.78, 0.8, 0.78), clamp(s, 0.0, 1.0));
        } else {
          // team overalls: accent side stripes and shoulders
          float side = step(0.128, abs(L.x)) * (torso + step(abs(vPart - 1.0), 0.5) * step(L.y, 0.97)) + step(abs(vPart - 8.0), 0.5) * step(0.135, abs(L.x));
          float yoke = step(1.4, L.y) * torso;
          c = mix(c, vAcc, clamp(side + yoke, 0.0, 1.0));
        }
      }
      #ifdef USE_BUMPMAP
        if (vCloth > 0.5) c *= 0.9 + 0.16 * texture2D(bumpMap, vBumpMapUv).r;
      #endif
      diffuseColor.rgb *= c;`,
  };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  const ft = foldTex(); if (ft) { mat.bumpMap = ft; mat.bumpScale = 0.9; }
  return animated(mat, uniforms, body, { decl, pre, frag });
}

// ---------------- heads, hair and hats ----------------
// Head-local metres from a unit-sphere direction: cranium, jaw and chin, flattened face, brow, nose, cheekbones,
// ears.
function headPoint(v, detail) {
  const x = v.x, y = v.y, z = v.z;
  let X = x * HX, Y = y * HY, Z = z * HZ;
  if (z > 0) Z *= 1 + 0.07 * Math.max(0, y + 0.2);
  if (y < 0) {
    const t = -y;
    X *= 1 - 0.3 * t * t;
    Z *= z > 0 ? 1 - 0.5 * t * t : 1 - 0.12 * t * t;
    if (z > 0 && y < -0.5) Y = -HY * (0.5 + (t - 0.5) * 0.55);                 // the back of the jaw tucks into the neck
  }
  if (z < 0) {
    Z *= 0.93;
    if (detail) {
      const ax = Math.abs(x), f = Math.max(0, -z) ** 3;
      Z -= 0.02 * Math.exp(-(x * x) / 0.01) * Math.exp(-((y + 0.17) ** 2) / 0.035) * f;       // nose
      Z -= 0.006 * Math.exp(-((y - 0.2) ** 2) / 0.01) * f;                                       // brow
      Z += 0.006 * Math.exp(-((ax - 0.36) ** 2) / 0.02 - ((y - 0.03) ** 2) / 0.01) * f;           // eye sockets
      X *= 1 + 0.04 * Math.exp(-((y + 0.1) ** 2) / 0.03);                                           // cheekbones
      Z -= 0.006 * Math.exp(-(x * x) / 0.05 - ((y + 0.85) ** 2) / 0.02) * f;                      // chin
      Z -= 0.004 * Math.exp(-(x * x) / 0.03 - ((y + 0.5) ** 2) / 0.006) * f;                      // lips
    }
  }
  if (detail) X *= 1 + 0.13 * Math.exp(-((Math.abs(z) - 0.02) ** 2) / 0.03 - ((y + 0.08) ** 2) / 0.04) * (Math.abs(x) > 0.85 ? 1 : 0);   // ears
  return v.set(X, Y, Z);
}
const HEAD_CACHE = new Map();
// Head at a level of detail (0 full, 1 mid); centre at the origin, face toward -z, uv = the face atlas cell.
export function headGeometry(lod = crowdLod()) {
  if (HEAD_CACHE.has(lod)) return HEAD_CACHE.get(lod);
  const g = new THREE.SphereGeometry(1, [20, 8, 8][lod] ?? 8, [14, 6, 6][lod] ?? 6);
  sculpt(g, (v) => headPoint(v, lod === 0));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.6);
  HEAD_CACHE.set(lod, g);
  return g;
}
// The head transform shared by heads, hair and hats: turn toward the cars, sit down / stand up with the body.
// aHead = (skin colour, face cell + 100 * seated, body scale / head scale, excite threshold)
const HEAD_DECL = 'attribute vec4 aHead;';
const HEAD_PRE = `
  float seatedH = floor((aHead.y + 0.5) / 100.0);
  ${SEAT('seatedH', 'aHead.w')}
  float nod = 0.07 * sin(uTime * 0.43 + ph * 4.0) + 0.06;
  objectNormal.yz = rot2(objectNormal.yz, -nod);
  objectNormal.xz = rot2(objectNormal.xz, look);`;
const HEAD_BODY = `
  transformed.yz = rot2(transformed.yz, -nod);
  transformed.xz = rot2(transformed.xz, look);
  transformed.x += sway * ${(NECK_TOP + HEAD_UP).toFixed(2)} * aHead.z;
  transformed.y -= drop * aHead.z;`;
export function headMaterial(uniforms) {
  const atlas = faceAtlas();
  const mat = new THREE.MeshStandardMaterial({ map: atlas ? atlas.map : null, roughness: 0.62 });
  const U = { uMask: { value: atlas ? atlas.mask : null } };
  return animated(mat, uniforms, HEAD_BODY, {
    decl: HEAD_DECL + ' varying vec3 vSkin;',
    pre: HEAD_PRE + '\n vSkin = unpackHex(aHead.x);',
    vertAfter: `#ifdef USE_MAP
      float cell = mod(aHead.y, 100.0);
      vMapUv = (vMapUv + vec2(mod(cell, 4.0), 1.0 - floor(cell / 4.0))) * vec2(0.25, 0.5);
      #endif`,
    frag: {
      uniforms: U,
      decl: 'uniform sampler2D uMask; varying vec3 vSkin;',
      replace: [['#include <map_fragment>', `#ifdef USE_MAP
        vec4 tx = texture2D(map, vMapUv); float mk = texture2D(uMask, vMapUv).r;
        diffuseColor.rgb *= mix(tx.rgb, tx.rgb * vSkin, mk);
        #else
        diffuseColor.rgb *= vSkin;
        #endif`]],
    },
  });
}

// Hair and hats ("wear"), one geometry per type, drawn over the head with the same transform. Types:
//   hair 1 short, 2 long, 3 ponytail, 4 curly, 5 bun, 6 buzz cut; hats 11 cap, 12 beanie, 13 sun hat, 14 helmet,
//   15 full-face helmet (visor). Per vertex: aShade (multiplies the instance colour; 0 = black visor) and aSway.
export const HAIR = { SHORT: 1, LONG: 2, PONY: 3, CURLY: 4, BUN: 5, BUZZ: 6 };
export const HAT = { CAP: 11, BEANIE: 12, SUN: 13, HELMET: 14, FULLFACE: 15 };
// hairline height (unit y) round the head, by angle from the front
const HAIRLINE = [[0, 0.56], [0.55, 0.5], [0.95, 0.28], [1.12, -0.05], [1.3, 0.1], [1.57, 0.32], [1.85, 0.12], [2.2, -0.2], [Math.PI, -0.5]];
const lerpTab = (tab, a) => { a = Math.abs(a); for (let i = 1; i < tab.length; i++) if (a <= tab[i][0]) { const [a0, y0] = tab[i - 1], [a1, y1] = tab[i]; return y0 + (y1 - y0) * (a - a0) / (a1 - a0); } return tab[tab.length - 1][1]; };
// A shell over the scalp: U around x V down to the hairline (or to minY), pushed out by thick(a, y).
function shell(U, V, thick, { line = (a) => lerpTab(HAIRLINE, a), minY = null, noise = 0 } = {}) {
  const pos = [], idx = [], v = new THREE.Vector3();
  for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) {
    const a = -Math.PI + (i / U) * Math.PI * 2;
    const yl = minY == null ? line(a) : minY;
    const th = (j / V) * Math.acos(Math.max(-0.99, Math.min(0.99, yl)));
    v.set(Math.sin(th) * Math.sin(a), Math.cos(th), -Math.sin(th) * Math.cos(a));
    const uy = v.y;
    headPoint(v, false);
    let t = thick(a, uy, j / V);
    if (noise) t += noise * (Math.sin(a * 7 + uy * 9) * Math.sin(a * 5 - uy * 11 + 1.3) + 0.5 * Math.sin(a * 13 + uy * 17));
    v.multiplyScalar(1 + t);
    pos.push(v.x, v.y, v.z);
  }
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const a = j * (U + 1) + i, b = a + 1, c = a + U + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function wearTag(g, shade = 1, swayFn = null) {
  if (g.index === null) mergeIdx(g);
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, s = new Float32Array(n), w = new Float32Array(n);
  for (let i = 0; i < n; i++) { s[i] = typeof shade === 'function' ? shade(g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i)) : shade; w[i] = swayFn ? swayFn(g.attributes.position.getY(i), g.attributes.position.getZ(i)) : 0; }
  g.setAttribute('aShade', new THREE.BufferAttribute(s, 1)); g.setAttribute('aSway', new THREE.BufferAttribute(w, 1));
  return g;
}
const WEAR_CACHE = new Map();
export function wearGeometry(type, lod = 0) {
  const key = type * 10 + lod;
  if (WEAR_CACHE.has(key)) return WEAR_CACHE.get(key);
  const full = lod === 0, U = full ? 18 : 8, V = full ? 7 : 3;
  const P = [];
  const tuft = full ? 0.012 : 0;
  if (type === 1) P.push(wearTag(shell(U, V, (a, y, f) => 0.05 + 0.035 * Math.max(0, y) - 0.03 * f * f, { noise: tuft })));
  else if (type === 6) P.push(wearTag(shell(U, V, () => 0.012, { line: (a) => lerpTab(HAIRLINE, a) - 0.05 })));
  else if (type === 4) P.push(wearTag(shell(full ? 26 : 12, full ? 10 : 5, (a, y, f) => 0.2 + 0.12 * Math.max(0, y) - 0.1 * f, { noise: full ? 0.05 : 0.02, line: (a) => lerpTab(HAIRLINE, a) - 0.08 })));
  else if (type === 2 || type === 3 || type === 5) {
    P.push(wearTag(shell(U, V, (a, y, f) => 0.06 + 0.03 * Math.max(0, y) - 0.03 * f * f, { noise: tuft * 0.5 })));
    if (type === 2) {
      // a curtain from the sides and back down to the shoulders, framing the face
      const pos = [], idx = [], R = full ? 6 : 3, C = full ? 14 : 8, v = new THREE.Vector3();
      for (let j = 0; j <= R; j++) for (let i = 0; i <= C; i++) {
        const a = 0.95 + (i / C) * (Math.PI * 2 - 1.9), f = j / R;
        v.set(Math.sin(a), 0.15, -Math.cos(a)); headPoint(v, false);
        const r = 1.12 + 0.18 * f + (full ? 0.02 * Math.sin(i * 2.1 + j) : 0);
        pos.push(v.x * r, 0.025 - f * 0.24, v.z * r + 0.012 * f);
      }
      for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const a = j * (C + 1) + i, b = a + 1, c = a + C + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      P.push(wearTag(g, (x, y) => 1 - 0.15 * Math.max(0, -y) / 0.24, (y) => Math.max(0, -y) / 0.24));
      // and the inside face of the curtain
      const g2 = g.clone(); const ix = g2.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
      const p2 = g2.attributes.position; for (let i = 0; i < p2.count; i++) p2.setXYZ(i, p2.getX(i) * 0.97, p2.getY(i), p2.getZ(i) * 0.97);
      g2.computeVertexNormals(); P.push(wearTag(g2, 0.6, (y) => Math.max(0, -y) / 0.24));
    } else if (type === 3) {
      P.push(wearTag(new THREE.TorusGeometry(0.018, 0.008, 4, 8).translate(0, 0.01, 0.112), 0.5));
      const tail = new THREE.LatheGeometry([V2(0.001, -0.17), V2(0.018, -0.12), V2(0.03, -0.04), V2(0.024, 0.0), V2(0.016, 0.02)], full ? 8 : 5);
      tail.rotateX(-0.35).translate(0, 0.0, 0.13);
      P.push(wearTag(tail, 1, (y) => Math.max(0, 0.02 - y) / 0.19));
    } else {
      P.push(wearTag(new THREE.SphereGeometry(0.042, full ? 10 : 6, full ? 7 : 4).scale(1, 0.85, 0.9).translate(0, 0.085, 0.085)));
    }
  } else if (type === 11) {
    // cap: crown with panels, a button, a curved brim
    P.push(wearTag(shell(U, V, (a, y) => 0.11 + 0.02 * Math.max(0, y), { line: (a) => 0.28 + 0.05 * Math.cos(a) }), (x, y, z) => 0.94 + 0.06 * Math.sign(Math.sin(Math.atan2(x, -z) * 3))));
    if (full) P.push(wearTag(new THREE.SphereGeometry(0.008, 5, 3).translate(0, HY * 1.12, 0), 0.8));
    const pos = [], idx = [], A = full ? 12 : 6;
    for (let side = 0; side < 2; side++) for (let i = 0; i <= A; i++) for (let j = 0; j <= 1; j++) {
      const a = -1.15 + (i / A) * 2.3, r0 = 0.083, r = r0 + j * (0.075 * Math.cos(a * 0.85));
      const y = 0.03 - j * 0.012 - side * 0.006 - 0.008 * (1 - Math.cos(a)) * j;
      pos.push(Math.sin(a) * r * 1.02, y, -Math.cos(a) * r - 0.006);
    }
    const W = (A + 1) * 2;
    for (let i = 0; i < A; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, c, b, d);
      idx.push(W + a, W + c, W + b, W + c, W + d, W + b);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    P.push(wearTag(g, 0.9));
  } else if (type === 12) {
    P.push(wearTag(shell(U, V, (a, y) => 0.12 + 0.06 * Math.max(0, y) ** 2, { line: (a) => 0.3 - 0.12 * Math.abs(a) / Math.PI }), (x, y) => 0.88 + 0.12 * Math.abs(Math.sin(Math.atan2(x, y) * 30))));
    P.push(wearTag(shell(U, 1, () => 0.15, { line: (a) => 0.3 - 0.12 * Math.abs(a) / Math.PI }).translate(0, -0.004, 0), 0.8));
    if (full) P.push(wearTag(new THREE.SphereGeometry(0.03, 7, 5).translate(0, HY * 1.24, 0.005), 0.95));
  } else if (type === 13) {
    // sun hat: crown with a band, wide soft brim (two-sided)
    const prof = [[0.0, 0.135], [0.07, 0.132], [0.088, 0.11], [0.094, 0.055], [0.1, 0.04], [0.17, 0.02], [0.175, 0.012], [0.17, 0.014], [0.1, 0.032], [0.092, 0.03]].reverse();
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => V2(r, y)), full ? 16 : 8);
    g.scale(1, 1, 1.12).translate(0, 0.0, 0.004);
    P.push(wearTag(g, (x, y) => (y > 0.05 && y < 0.064 ? 0.45 : 1)));
  } else if (type === 14 || type === 15) {
    // helmet shell (crew, open face with a visor strip on 15)
    const sh = new THREE.SphereGeometry(1, full ? 18 : 10, full ? 12 : 6, 0, Math.PI * 2, 0, Math.PI * (type === 15 ? 0.78 : 0.62));
    sculpt(sh, (v) => { headPoint(v, false); v.multiplyScalar(1.3); v.y += 0.01; });
    P.push(wearTag(sh, type === 15 ? (x, y, z) => (z < -0.06 && y < 0.03 && y > -0.06 && Math.abs(x) < 0.08 ? 0.02 : 1) : 1));
  }
  const out = merge(P, ['position', 'normal', 'aShade', 'aSway']);
  out.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.05, 0), 0.6);
  WEAR_CACHE.set(key, out);
  return out;
}
export function wearMaterial(uniforms) {
  return animated(new THREE.MeshStandardMaterial({ roughness: 0.8 }), uniforms, `
    transformed.x += aSway * 0.025 * sin(uTime * 2.3 + ph);
    transformed.z += aSway * 0.02 * sin(uTime * 1.7 + ph * 2.0);` + HEAD_BODY, {
    decl: HEAD_DECL + ' attribute float aWearCol; attribute float aShade; attribute float aSway; varying vec3 vWear;',
    pre: HEAD_PRE + '\n vWear = unpackHex(aWearCol) * aShade;',
    frag: { decl: 'varying vec3 vWear;', body: 'diffuseColor.rgb *= vWear;' },
  });
}
// Old hat API (one geometry with every hat and an aHatType switch) mapped to the new wear set.
export function hatGeometry(lod = crowdLod(), only = 11) { return wearGeometry(only < 10 ? only + 10 : only, lod); }
export function hatMaterial(uniforms) { return wearMaterial(uniforms); }

// Instance-attribute block for n bodies (see personMaterial). Returns typed arrays and an attach(geo) helper.
export function personAttributes(n) {
  const A = {
    aPhase: new Float32Array(n), aStyle: new Float32Array(n * 4), aMisc: new Float32Array(n * 4),
    aCols: new Float32Array(n * 4), aArm: new Float32Array(n * 4), aBuild: new Float32Array(n * 4),
  };
  A.set = (k, o) => {
    A.aPhase[k] = o.phase ?? 0;
    A.aStyle.set([o.pose ?? 0, o.waveSide ?? 1, o.seated === 2 ? 2 : o.seated ? 1 : 0, (o.longSleeves ? 1 : 0) + (o.shorts ? 2 : 0) + (o.print ? [0, 4, 8, 16][o.print] : 0)], k * 4);
    A.aMisc.set([o.umbrella ?? 9, o.poncho ?? 9, o.variant ?? 0, o.exciteAt ?? 0.6], k * 4);
    A.aCols.set([o.shirt ?? 0xffffff, o.pants ?? 0x2f4a7a, o.skin ?? SKIN[1], o.acc ?? 0xffffff], k * 4);
    A.aArm.set([o.armL ?? 0.1, o.armR ?? 0.1, packAng(o.axL ?? 0.05, o.ebL ?? 0.2, o.ayL ?? 0), packAng(o.axR ?? 0.05, o.ebR ?? 0.2, o.ayR ?? 0)], k * 4);
    A.aBuild.set([o.female ? 1 : 0, o.build ?? 0.3, o.hairCol ?? HAIR_COLS[1], o.shoes ?? 0x1b1b1d], k * 4);
  };
  A.attrs = () => {
    const out = {};
    for (const [name, size] of [['aPhase', 1], ['aStyle', 4], ['aMisc', 4], ['aCols', 4], ['aArm', 4], ['aBuild', 4]]) {
      const attr = new THREE.InstancedBufferAttribute(A[name], size);
      if (name === 'aArm') attr.setUsage(THREE.DynamicDrawUsage);
      out[name] = attr;
    }
    return out;
  };
  A.attach = (geo) => { const at = A.attrs(); for (const k in at) geo.setAttribute(k, at[k]); return at; };
  return A;
}

// Hand position (local, standing, before seating) for a side (-1 / 1), arm angles az (out to the side), ax
// (forward), elbow bend eb and ay (across the body), applied in the shader's order.
export function handLocal(side, az, ax = 0, out = new THREE.Vector3(), eb = 0, ay = 0) {
  let y = -GRIP * Math.cos(eb), z = -GRIP * Math.sin(eb);
  y -= UA;
  const c = Math.cos(ax), s = Math.sin(ax);
  const y2 = c * y - s * z, z2 = s * y + c * z;
  const a = az * side, x = -Math.sin(a) * y2, b = ay * side;
  return out.set(side * SX + Math.cos(b) * x - Math.sin(b) * z2, SY + Math.cos(a) * y2, Math.sin(b) * x + Math.cos(b) * z2);
}

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const mkInst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = n; m.castShadow = false; m.frustumCulled = false; return m; };
// A geometry that shares a template's vertex data and adds per-instance attributes.
function shareGeo(src, inst) {
  const g = new THREE.BufferGeometry();
  for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
  g.setIndex(src.index);
  for (const k in inst) g.setAttribute(k, inst[k]);
  g.boundingSphere = src.boundingSphere;
  return g;
}
const SEAT_ADULT = 1;

// A set of heads with their hair and hats. list: [{ m (Matrix4 of the head), skin, cell, seated, ratio,
// exciteAt, phase, hair, hairCol, hat, hatCol }]. Returns per-LOD factories that make instanced meshes
// (heads, one mesh per hair / hat type) sharing the instance data.
export function headSet(list) {
  const n = list.length;
  const mat = new Float32Array(n * 16), ph = new Float32Array(n), hd = new Float32Array(n * 4);
  list.forEach((h, k) => { h.m.toArray(mat, k * 16); ph[k] = h.phase; hd.set([h.skin, h.cell + 100 * (h.seated || 0), h.ratio ?? 1, h.exciteAt ?? 0.6], k * 4); });
  const mAttr = new THREE.InstancedBufferAttribute(mat, 16), base = { aPhase: new THREE.InstancedBufferAttribute(ph, 1), aHead: new THREE.InstancedBufferAttribute(hd, 4) };
  // per wear type: subset arrays
  const types = new Map();
  list.forEach((h, k) => { for (const [t, c] of [[h.hair, h.hairCol], [h.hat, h.hatCol]]) if (t) { if (!types.has(t)) types.set(t, []); types.get(t).push([k, c]); } });
  const wear = [...types].map(([t, items]) => {
    const m = items.length, M = new Float32Array(m * 16), P = new Float32Array(m), H = new Float32Array(m * 4), C = new Float32Array(m);
    items.forEach(([k, c], j) => { M.set(mat.subarray(k * 16, k * 16 + 16), j * 16); P[j] = ph[k]; H.set(hd.subarray(k * 4, k * 4 + 4), j * 4); C[j] = c; });
    return { type: t, count: m, mAttr: new THREE.InstancedBufferAttribute(M, 16), inst: { aPhase: new THREE.InstancedBufferAttribute(P, 1), aHead: new THREE.InstancedBufferAttribute(H, 4), aWearCol: new THREE.InstancedBufferAttribute(C, 1) } };
  });
  return {
    count: n,
    meshes(lod, headMat, wearMat) {
      const out = [];
      if (!n) return out;
      const h = new THREE.InstancedMesh(shareGeo(headGeometry(lod), base), headMat, n);
      h.instanceMatrix = mAttr; out.push(h);
      for (const w of wear) {
        const wm = new THREE.InstancedMesh(shareGeo(wearGeometry(w.type, lod), w.inst), wearMat, w.count);
        wm.instanceMatrix = w.mAttr; out.push(wm);
      }
      for (const m of out) { m.castShadow = false; m.computeBoundingSphere(); }
      return out;
    },
  };
}

// Live crowds, so setCrowdRain reaches every crowd built (held weakly; old races can be collected).
const CROWDS = new Set();
let RAIN = 0;
// Rain on every crowd: 0 dry .. 1 downpour. Umbrellas open over a share of the fans as k rises and some pull
// on ponchos. Cheap to call every frame: only acts when k moved by more than 0.02.
export function setCrowdRain(k) {
  k = Math.max(0, Math.min(1, +k || 0));
  RAIN = k;
  for (const ref of CROWDS) { const c = ref.deref(); if (c) c.setRain(k); else CROWDS.delete(ref); }
}

// Distances (m) at which a cell switches to the mid and the far version, by graphics level.
const LOD_DIST = { high: [42, 125], medium: [8, 20], low: [-1, 26] };
const CELL = 36;

// spots: [{x, y, z, yaw}] where yaw turns the fan to face the track (local -z faces the track).
// opts.climate: 'cold' | 'cool' | 'mild' | 'hot' (defaults from the theme of the sky built last).
export function buildCrowd(scene, spots, extraColors = [], opts = {}) {
  const lvl = quality().level;
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0.25 }, uRain: { value: RAIN }, uCalm: { value: 0 } };
  const keep = lvl === 'low' ? 0.2 : lvl === 'medium' ? 0.6 : 1;   // PERF: Low 0.3 -> 0.2 (triangle budget)
  if (keep < 1) spots = spots.filter(() => Math.random() < keep);
  const theme = SKY_SHARED.theme;
  const climate = opts.climate || (theme ? (theme.backdrop?.snow ? 'cold' : theme.trees?.kind === 'round' && theme.backdrop?.kind === 'hills' ? 'cool'
    : ['palm', 'eucalypt', 'banyan'].includes(theme.trees?.kind) ? 'hot' : 'mild') : 'mild');
  const cold = climate === 'cold' ? 1 : climate === 'cool' ? 0.6 : climate === 'hot' ? 0 : 0.3;
  const night = theme && theme.floodlights ? 1 : 0;
  const sunny = (1 - cold) * (1 - night);
  const merch = TEAMS.map((t) => t.slice());
  for (const c of extraColors) if (!merch.some((t) => t[0] === c)) merch.push([c, 0xf4f4f4]);
  const shirts = SHIRTS.concat(extraColors);

  // ---- who is who ----
  const people = [];   // { base, yaw, sx, sy, o (body attrs), head (head attrs) }
  const flagged = [], umbrellas = [], phones = [];
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), off = new THREE.Vector3(), hand = new THREE.Vector3();
  const addPerson = (base, yaw, { child = false, female = Math.random() < 0.42, seated = 0, inStand = false, flag = false, parent = null } = {}) => {
    const phase = parent ? parent.o.phase : Math.random() * 6.283;
    const sy = child ? (parent ? rnd(0.5, 0.58) : rnd(0.56, 0.78)) : female ? rnd(0.9, 1.0) : rnd(0.95, 1.08);
    const build = child ? rnd(0, 0.3) : Math.random() ** 1.6;
    const sx = sy * (1 + build * 0.12) * rnd(0.97, 1.03);
    const skin = parent && Math.random() < 0.8 ? parent.o.skin : pick(SKIN);
    let variant = 0;
    if (Math.random() < 0.08 + 0.35 * cold) variant |= 1;
    else if (Math.random() < 0.08 + 0.3 * cold) variant |= 2;
    if (Math.random() < 0.06 + 0.3 * cold) variant |= 4;
    const team = Math.random() < 0.3 ? pick(merch) : null;
    let shirt = team ? team[0] : variant & 1 && Math.random() < 0.6 ? pick(JACKETS) : pick(shirts);
    const waveSide = Math.random() < 0.5 ? -1 : 1;
    const umb = !flag && !parent && Math.random() < (inStand ? 0.12 : 0.4);
    let pose = flag ? 2 : parent ? 3 : pick([0, 0, 1, 1, 6, 6, 6, 7, 8]);
    if (pose === 7 && (child || umb)) pose = 6;
    if (pose === 8 && night === 0 && Math.random() < 0.5) pose = 6;
    const hairCol = child ? pick(HAIR_COLS.slice(0, 8)) : Math.random() < 0.12 && !female ? pick(HAIR_COLS.slice(9)) : pick(HAIR_COLS.slice(0, 9));
    const o = {
      phase, pose, waveSide, seated: umb && seated ? 2 : seated, skin, shirt, variant, female, build, hairCol,
      pants: female && Math.random() < 0.3 ? pick([0x22324f, 0x1e1e22, 0x6b5a48, 0xe9e4d8, 0x9b3a48]) : pick(PANTS),
      acc: team ? team[1] : variant & 4 ? pick(FLAG_COLS.concat(extraColors)) : pick([0xf4f4f4, 0xd8d8d8, 0x222222, 0x3a5a80]),
      print: team && !(variant & 1) ? 1 : 0,
      longSleeves: (variant & 3) || Math.random() < 0.12 + 0.5 * cold, shorts: !(variant & 3) && Math.random() < 0.35 * (1 - cold) + (child ? 0.2 : 0),
      umbrella: umb ? rnd(0.12, 0.85) : 9, poncho: !umb && Math.random() < 0.3 ? rnd(0.2, 0.95) : 9,
      exciteAt: parent ? 0.2 : rnd(0.3, 0.85), shoes: pick(SHOES),
    };
    if (variant & 1 && team) o.acc = team[1];
    // head: face, hair, hat
    const hs = child ? Math.min(0.9, sy * 1.45) : sy * rnd(0.96, 1.03) * (female ? 0.97 : 1);
    const cell = child ? FACE.CHILD : female ? (Math.random() < 0.3 * sunny ? FACE.SUN_W : pick(FACE.WOMAN)) : (Math.random() < 0.3 * sunny ? FACE.SUN_M : pick(FACE.MAN));
    let hair = female ? pick([2, 2, 3, 3, 5, 4, 1]) : pick([1, 1, 1, 6, 6, 4, 0, 2]);
    if (!female && cell === 2 && Math.random() < 0.5) hair = 0;
    const r = Math.random();
    let hat = 0, hatCol = 0;
    if (r < 0.22 * cold) hat = 12; else if (r < 0.22 * cold + 0.2) hat = 11; else if (r < 0.22 * cold + 0.2 + 0.1 * sunny) hat = 13;
    if (hat === 11 && hair === 4) hat = 0;
    if (hat) hatCol = hat === 11 && team ? team[0] : hat === 13 ? pick([0xe9dfc8, 0xc2b28f, 0xf4f4f4, 0x2b2f36]) : Math.random() < 0.5 ? shirt : pick(shirts.concat(JACKETS));
    if (hat === 12 && (hair === 2 || hair === 4)) hair = hair === 2 ? 2 : 1;
    const p = { base, yaw, sx, sy, hs, o, head: { skin, cell, seated: o.seated, ratio: sy / hs, exciteAt: o.exciteAt, phase, hair, hairCol, hat, hatCol } };
    people.push(p);
    q.setFromAxisAngle(up, yaw);
    if (flag) flagged.push({ yaw, base: base.clone(), sx, sy, side: waveSide, phase });
    if (umb) umbrellas.push({ yaw, base: base.clone(), sx, sy, side: waveSide, phase, thr: o.umbrella, seated: !!o.seated });
    if (lvl !== 'low' && (pose === 8 || (!flag && Math.random() < 0.08))) {
      // a phone held up in front of the face, toward the track
      off.set(waveSide * 0.08, (1.7 - (o.seated ? THIGH : 0)) * sy, -0.35).applyQuaternion(q);
      phones.push({ x: base.x + off.x, y: base.y + off.y, z: base.z + off.z, color: 0xdfe9ff, size: 0.09, mode: 2, phase: Math.random() * 100 });
    }
    return p;
  };
  const tmp = new THREE.Vector3();
  for (const s of spots) {
    const inStand = s.y > 0.5;
    const flag = Math.random() < 0.22;
    const yaw = s.yaw + rnd(-0.2, 0.2);
    const base = new THREE.Vector3(s.x, s.y, s.z);
    const isChild = Math.random() < 0.07;
    const p = addPerson(base, yaw, { flag: flag && !isChild, inStand, child: isChild, seated: inStand && !flag && Math.random() < 0.4 ? SEAT_ADULT : 0 });
    if (!inStand && !flag && !isChild && Math.random() < 0.05) {
      // a child on the parent's shoulders, legs either side of the parent's head
      q.setFromAxisAngle(up, yaw);
      const cs = rnd(0.5, 0.58);
      off.set(0, 1.47 * p.sy - (HIPY - THIGH) * cs, 0.05).applyQuaternion(q);
      addPerson(base.clone().add(off), yaw, { child: true, seated: 2, parent: p });
    } else if (!inStand && !isChild && Math.random() < 0.06) {
      // a child standing beside the parent
      q.setFromAxisAngle(up, yaw);
      off.set(rnd(0.35, 0.45) * (Math.random() < 0.5 ? -1 : 1), 0, rnd(-0.15, 0.1)).applyQuaternion(q);
      tmp.copy(base).add(off);
      addPerson(tmp.clone(), yaw + rnd(-0.3, 0.3), { child: true });
    }
  }
  // ---- banners (Medium/High): pairs of neighbours in the stands stand up and hold a home-made banner between
  // them, just in front of their chests; both share one phase, so they jump together and the banner with them ----
  const banners = [];
  if (lvl !== 'low' && hasDoc()) {
    const grid = new Map(), G = 2;
    const gk = (x, z) => Math.floor(x / G) * 73856093 ^ Math.floor(z / G) * 19349663;
    const ok = (p) => p.base.y > 0.5 && p.sy > 0.85 && p.o.pose !== 2 && p.o.pose !== 3 && p.o.umbrella > 1 && !p.used;
    for (const p of people) if (ok(p)) { const k = gk(p.base.x, p.base.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
    const side = new THREE.Vector3();
    for (const a of people) {
      if (!ok(a) || Math.random() > 0.045) continue;
      side.set(1, 0, 0).applyAxisAngle(up, a.yaw);
      let best = null, bd = 9;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const b of grid.get(gk(a.base.x + dx * G, a.base.z + dz * G)) || []) {
          if (b === a || !ok(b) || Math.abs(b.base.y - a.base.y) > 0.15) continue;
          off.subVectors(b.base, a.base);
          const lat = Math.abs(off.dot(side)), dep = Math.abs(off.length() ** 2 - lat * lat) ** 0.5;
          if (lat < 0.55 || lat > 1.6 || dep > 0.3) continue;
          if (lat < bd) { bd = lat; best = b; }
        }
      }
      if (!best) continue;
      a.used = best.used = true;
      // both hold it up in front at chest height: the hand toward the partner on the top edge, the other on the
      // end (arm angles solved with handLocal for hands ~0.3 m in front, 1.5 m up)
      const bRight = off.subVectors(best.base, a.base).dot(side) > 0;
      for (const h of [a, best]) {
        const innerR = h === a ? bRight : !bRight;
        const I = BANNER_ARMS.inner, O = BANNER_ARMS.outer, R = innerR ? I : O, L = innerR ? O : I;
        Object.assign(h.o, { seated: 0, pose: 4, armL: L[0], axL: L[1], ebL: L[2], ayL: L[3], armR: R[0], axR: R[1], ebR: R[2], ayR: R[3] });
        h.head.seated = 0; h.o.phase = h.head.phase = a.o.phase;
      }
      banners.push({ a, b: best, kind: Math.floor(Math.random() * BANNERS.length) });
    }
  }
  const N = people.length;

  // ---- cells ----
  const cellMap = new Map();
  for (const p of people) {
    const key = Math.floor(p.base.x / CELL) * 100003 + Math.floor(p.base.z / CELL);
    if (!cellMap.has(key)) cellMap.set(key, []);
    cellMap.get(key).push(p);
  }
  const bodyMat = personMaterial(uniforms), headMat = headMaterial(uniforms), wearMat = wearMaterial(uniforms);
  const m4 = new THREE.Matrix4(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
  const cells = [], meshes = [];
  for (const list of cellMap.values()) {
    const n = list.length, A = personAttributes(n), M = new Float32Array(n * 16);
    const heads = [];
    const center = new THREE.Vector3();
    list.forEach((p, k) => {
      A.set(k, p.o);
      q.setFromAxisAngle(up, p.yaw);
      m4.compose(p.base, q, sv.set(p.sx, p.sy, p.sx)).toArray(M, k * 16);
      off.set(0, NECK_TOP * p.sy + HEAD_UP * p.hs, 0);
      pv.copy(p.base).add(off);
      heads.push({ ...p.head, m: new THREE.Matrix4().compose(pv, q, sv.set(p.hs, p.hs, p.hs)) });
      center.add(p.base);
    });
    center.multiplyScalar(1 / n);
    let radius = 0; for (const p of list) radius = Math.max(radius, p.base.distanceTo(center));
    const inst = A.attrs(), mAttr = new THREE.InstancedBufferAttribute(M, 16), hset = headSet(heads);
    const lods = [0, 1, 2].map((l) => {
      if (lvl === 'low' && l === 0) return null;
      const body = new THREE.InstancedMesh(shareGeo(personGeometry(l), inst), bodyMat, n);
      body.instanceMatrix = mAttr; body.castShadow = false; body.computeBoundingSphere();
      body.userData.lod = l;
      if (l === 0 || (lvl === 'low' && l === 1)) body.userData.crowd = true;
      const ms = [body, ...(l < 2 ? hset.meshes(l, headMat, wearMat) : [])];
      for (const m of ms) { m.visible = false; scene.add(m); meshes.push(m); }
      return ms;
    });
    cells.push({ center, radius: radius + 2, lods, cur: -1 });
  }

  // ---- flags: pole + cloth held up in the flag hand ----
  const poleGeo = new THREE.CylinderGeometry(0.014, 0.016, 1.6, 5); poleGeo.translate(0, 0.8, 0);
  const clothGeo = new THREE.PlaneGeometry(0.9, 0.56, 8, 2); clothGeo.translate(0.45, 1.3, 0);
  const poles = mkInst(poleGeo, animated(new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.6, metalness: 0.3 }), uniforms, ''), flagged.length);
  const clothMat = animated(new THREE.MeshStandardMaterial({ map: hasDoc() ? flagAtlas() : null, side: THREE.DoubleSide, roughness: 0.9 }), uniforms,
    `float f = max(transformed.x, 0.0);
     transformed.z += sin(transformed.x * 5.0 - uTime * (7.0 + exc * 5.0) + ph) * 0.13 * f;
     transformed.y += sin(transformed.x * 3.0 - uTime * 5.0 + ph) * 0.04 * f;`,
  { decl: 'attribute float aKind;', vertAfter: '#ifdef USE_MAP\n vMapUv = (vMapUv + vec2(mod(aKind, 2.0), 1.0 - floor(aKind / 2.0))) * 0.5;\n#endif' });
  const cloths = mkInst(clothGeo, clothMat, flagged.length);
  const polePhase = new Float32Array(Math.max(1, flagged.length)), clothPhase = new Float32Array(Math.max(1, flagged.length)), clothKind = new Float32Array(Math.max(1, flagged.length));
  const col = new THREE.Color(), p = new THREE.Vector3(), qf = new THREE.Quaternion().setFromAxisAngle(up, Math.PI);
  flagged.forEach((f, j) => {
    q.setFromAxisAngle(up, f.yaw);
    handLocal(f.side, 2.4, 0, hand, 0.15);
    off.set(hand.x * f.sx, hand.y * f.sy - 0.5, hand.z - 0.03).applyQuaternion(q);
    p.copy(f.base).add(off);
    m4.compose(p, q, sv.set(1, 1, 1));
    poles.setMatrixAt(j, m4); polePhase[j] = f.phase;
    if (f.side < 0) m4.compose(p, q.clone().multiply(qf), sv);
    cloths.setMatrixAt(j, m4);
    cloths.setColorAt(j, col.setHex(pick(FLAG_COLS.concat(extraColors))));
    clothPhase[j] = f.phase; clothKind[j] = Math.floor(Math.random() * 4);
  });
  cloths.geometry.setAttribute('aKind', new THREE.InstancedBufferAttribute(clothKind, 1));

  // ---- umbrellas: canopy + pole, opening as the rain gets heavier ----
  const ug = umbrellaGeometry();
  const umbMesh = mkInst(ug, animated(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }), uniforms,
    `float op = smoothstep(aThr, aThr + 0.06, uRain);
     float can = step(0.5, aCanopy);
     transformed.xz *= mix(1.0, mix(0.15, 1.0, op), can);
     transformed.y = mix(transformed.y, transformed.y * (0.8 + 0.2 * op), can);
     transformed *= step(0.001, op);`, { decl: 'attribute float aThr; attribute float aCanopy;' }), umbrellas.length);
  const umbThr = new Float32Array(Math.max(1, umbrellas.length)), umbPhase = new Float32Array(Math.max(1, umbrellas.length));
  const dir = new THREE.Vector3(), qa = new THREE.Quaternion();
  umbrellas.forEach((u, j) => {
    q.setFromAxisAngle(up, u.yaw);
    handLocal(u.side, -0.39, -0.14, hand, 1.67, -0.15);
    const seatDrop = u.seated ? THIGH : 0;
    const hx = hand.x * u.sx, hy = (hand.y - seatDrop) * u.sy, hz = hand.z * u.sx;
    // pole from the hand to a point above the head
    const ty = (2.08 - seatDrop) * u.sy, tz = 0.0;
    dir.set(-hx * 0.5, ty - hy, tz - hz);
    const len = dir.length(); dir.normalize();
    qa.setFromUnitVectors(up, dir);
    off.set(hx, hy, hz).applyQuaternion(q);
    p.copy(u.base).add(off);
    m4.compose(p, q.clone().multiply(qa), sv.set(1, len / 1.1, 1));
    umbMesh.setMatrixAt(j, m4); umbMesh.setColorAt(j, col.setHex(pick(UMBRELLA)));
    umbThr[j] = u.thr; umbPhase[j] = u.phase;
  });
  ug.setAttribute('aThr', new THREE.InstancedBufferAttribute(umbThr, 1));

  // banner cloth: sags in the middle, ripples in the wind, pulled taut when the holders jump
  const bannerGeo = new THREE.PlaneGeometry(1, 1, 8, 1);
  const bannerMesh = mkInst(bannerGeo, animated(new THREE.MeshStandardMaterial({ map: banners.length ? bannerAtlas() : null, side: THREE.DoubleSide, roughness: 0.92 }), uniforms,
    `float bx = transformed.x * 2.0;
     transformed.y -= (1.0 - bx * bx) * 0.12 * (1.0 - 0.6 * exc);
     transformed.z += sin(transformed.x * 9.0 - uTime * 3.0 + ph) * 0.02 * (1.0 - bx * bx);`,
  { decl: 'attribute float aKind;', vertAfter: '#ifdef USE_MAP\n vMapUv = (vMapUv + vec2(mod(aKind, 2.0), 3.0 - floor(aKind / 2.0))) * vec2(0.5, 0.25);\n#endif' }), banners.length);
  const banPhase = new Float32Array(Math.max(1, banners.length)), banKind = new Float32Array(Math.max(1, banners.length));
  banners.forEach((bn, j) => {
    const { a, b } = bn;
    p.copy(a.base).add(b.base).multiplyScalar(0.5);
    off.subVectors(b.base, a.base);
    const yaw = a.yaw + 0.5 * Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
    q.setFromAxisAngle(up, yaw);
    const fwd = off.set(0, 0, -0.3).applyQuaternion(q);
    p.add(fwd); p.y += 1.32 * Math.min(a.sy, b.sy);
    q.setFromAxisAngle(up, yaw + Math.PI);          // the painted side faces the track
    m4.compose(p, q, sv.set(a.base.distanceTo(b.base) + 0.45, 0.52, 1));
    bannerMesh.setMatrixAt(j, m4); bannerMesh.setColorAt(j, col.setHex(0xffffff));
    banPhase[j] = a.o.phase; banKind[j] = bn.kind;
  });
  bannerGeo.setAttribute('aKind', new THREE.InstancedBufferAttribute(banKind, 1));
  bannerMesh.name = 'crowd-banners';

  const setPhase = (mesh, arr) => mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(arr, 1));
  setPhase(poles, polePhase); setPhase(cloths, clothPhase); setPhase(umbMesh, umbPhase); setPhase(bannerMesh, banPhase);
  for (const m of [poles, cloths, umbMesh, bannerMesh]) {
    if (!m.count) continue;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true;
    m.frustumCulled = true; m.geometry.computeBoundingSphere(); m.geometry.boundingSphere.radius += 1.5; m.computeBoundingSphere();
    scene.add(m); meshes.push(m);
  }
  // phones at night: small glowing screens with the odd camera flash (not on Low)
  const phoneMesh = phones.length ? buildGlows(scene, phones, { grow: 0.004, fade: [300, 1500] }) : null;

  // ---- level of detail: pick each cell's version from the camera distance, before every render ----
  const [dMid, dFar] = LOD_DIST[lvl] || LOD_DIST.medium;
  const camPos = new THREE.Vector3();
  function view(camera) {
    camPos.setFromMatrixPosition(camera.matrixWorld);
    for (const c of cells) {
      const d = Math.max(0, camPos.distanceTo(c.center) - c.radius);
      const h = c.cur < 0 ? 0 : 4;    // a little hysteresis
      let l = d < dMid + (c.cur === 0 ? h : -h) ? 0 : d < dFar + (c.cur <= 1 ? h : -h) ? 1 : 2;
      if (!c.lods[l]) l = 1;
      if (l === c.cur) continue;
      if (c.cur >= 0) for (const m of c.lods[c.cur]) m.visible = false;
      for (const m of c.lods[l]) m.visible = true;
      c.cur = l;
    }
  }
  const prev = scene.onBeforeRender;
  scene.onBeforeRender = function (r, s, camera, rt) { prev.call(this, r, s, camera, rt); view(camera); };

  const crowd = {
    count: N,
    meshes, phones: phoneMesh, cells,
    update(dt, excite) {
      uniforms.uTime.value += dt;
      uniforms.uExcite.value += (excite - uniforms.uExcite.value) * Math.min(1, dt * 3);
    },
    // 0..1; only acts when it moved by more than 0.02
    setRain(k) {
      k = Math.max(0, Math.min(1, +k || 0));
      if (Math.abs(k - uniforms.uRain.value) <= 0.02 && !(k === 0 && uniforms.uRain.value !== 0)) return;
      uniforms.uRain.value = k;
    },
    get rain() { return uniforms.uRain.value; },
    view,
  };
  CROWDS.add(new WeakRef(crowd));
  return crowd;
}

// Umbrella: pole along +y from the hand (length 1.1) and an eight-panel canopy in alternating shades.
function umbrellaGeometry() {
  const parts = [];
  const pole = new THREE.CylinderGeometry(0.012, 0.012, 1.25, 4).translate(0, 0.55, 0);
  const handle = new THREE.TorusGeometry(0.04, 0.01, 3, 6, Math.PI).rotateZ(Math.PI).translate(0.04, -0.05, 0);
  const canopy = new THREE.ConeGeometry(0.62, 0.26, 8, 1, true).toNonIndexed().translate(0, 1.1 + 0.13, 0);
  const add = (g, shade, isCanopy) => {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, c = new Float32Array(n * 3), cn = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = typeof shade === 'function' ? shade(Math.floor(i / 3)) : shade;
      c.set(isCanopy ? [s, s, s] : [0.15, 0.15, 0.16], i * 3); cn[i] = isCanopy ? 1 : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aCanopy', new THREE.BufferAttribute(cn, 1));
    parts.push(g);
  };
  add(pole, 0, false); add(handle, 0, false);
  add(canopy, (tri) => (tri % 2 ? 1 : 0.78), true);
  let nv = 0; for (const g of parts) nv += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aCanopy', 1]]) {
    const a = new Float32Array(nv * size); let o = 0;
    for (const g of parts) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  return out;
}
