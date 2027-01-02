// Capture the README images and gameplay GIF from a running build, in headless Chrome over the
// Chrome DevTools Protocol. No npm packages: Node 22+ (global fetch and WebSocket) and Chrome.
//
//   python3 -m http.server 8765 &        (from the repo root)
//   node tools/capture.mjs http://localhost:8765/ [--only=hero,og,gif,night,...] [--gif-encoder=js]
//
// Options: --only=<names> (hero, og, night, rain, bikes, arcade, cockpit, crowd, gif), --quality=low|medium|high
// (default high), --out=<dir> (default docs), --gif-frames=N (cap frames per clip, for a quick test),
// --gif-encoder=ffmpeg|js. VERBOSE=1 prints progress. CHROME=<path> picks the browser.
// Software rendering is slow: a full run at high quality takes a while on a busy machine.
//
// Writes docs/hero.jpg (1280x640), docs/og.jpg (1280x640 social preview), docs/shots/*.jpg and
// docs/gameplay.gif. The GIF is encoded with ffmpeg when it is installed, otherwise with the small
// encoder at the bottom of this file.
//
// Game time is driven by the script, not the wall clock: performance.now and requestAnimationFrame are
// replaced before the page loads, so each step advances the game by an exact amount however slowly the
// software renderer draws. That makes the GIF play at real speed at 15 fps.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const BASE = (args.find((a) => !a.startsWith('--')) || 'http://localhost:8765/').replace(/\/?$/, '/');
const ONLY = flag('only')?.split(',');
const QUALITY = flag('quality') || 'high';
const TS = 10;   // fast-forward factor while getting to the shot (see PRELOAD)
const OUT = flag('out') || join(ROOT, 'docs');
const GIF_ENCODER = flag('gif-encoder') || (spawnSync('which', ['ffmpeg']).status === 0 ? 'ffmpeg' : 'js');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const W = 1280, H = 640;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

// ---------------------------------------------------------------- shots
// params: URL options from the README. race: game seconds to run after the start lights.
// cam: a camera function run in the page before every frame (see CAMS below), or null for the game's own camera.
// hud: keep the race HUD visible. title: draw the title card (social preview).
const SHOTS = [
  { name: 'hero', file: 'hero.jpg', params: 'circuit=rani-bagh&time=sunset&weather=dry&mode=gp', race: 9,
    cam: ['chase', { back: 7.5, side: -2.6, up: 1.05, ahead: 26, atUp: 0.4, fov: 48, focus: 'player' }] },
  { name: 'og', file: 'og.jpg', params: 'circuit=cape-point&time=day&weather=dry&mode=gp', race: 8, title: true,
    cam: ['chase', { back: 8, side: 2.8, up: 1.2, ahead: 24, atUp: 0.6, fov: 50, focus: 'player' }] },
  { name: 'night', file: 'shots/night-dune-lights.jpg', params: 'circuit=dune-lights&time=night&weather=dry&mode=gp', race: 7,
    cam: ['chase', { back: 9, side: -3.5, up: 1.4, ahead: 22, atUp: 0.5, fov: 52, focus: 'player' }] },
  { name: 'rain', file: 'shots/rain-maple-ridge.jpg', params: 'circuit=maple-ridge&weather=wet&mode=gp', race: 8, hud: true,
    cam: ['game', {}] },
  { name: 'bikes', file: 'shots/superbikes-cape-point.jpg', params: 'circuit=cape-point&vehicle=bike&weather=dry&mode=gp', race: 12,
    cam: ['side', { dist: 5.5, up: 0.7, lead: 0.6, fov: 42, focus: 'cornering' }] },
  { name: 'arcade', file: 'shots/arcade-marina-quay.jpg', params: 'circuit=marina-quay&mode=arcade&weather=dry', race: 10, hud: true,
    setup: `__apex.give('pulse')`, cam: ['game', {}], fire: true },
  { name: 'cockpit', file: 'shots/cockpit-palm-reef.jpg', params: 'circuit=palm-reef&weather=dry&mode=gp&cam=cockpit', race: 7, hud: true,
    cam: null },
  { name: 'crowd', file: 'shots/crowd-lakeside-park.jpg', params: 'circuit=lakeside-park&weather=dry&mode=gp', race: 2.2,
    cam: ['grandstand', { fov: 46 }] },
];
// The GIF: a few clips, ~7 s in all at 15 fps.
const GIF = {
  file: 'gameplay.gif', fps: 15, width: 640,
  clips: [
    { params: 'circuit=rani-bagh&time=sunset&weather=dry&mode=arcade', race: 6, secs: 2.6, hud: true, cam: ['game', {}] },
    { params: 'circuit=dune-lights&time=night&weather=dry&mode=gp', race: 7, secs: 2.2,
      cam: ['chase', { back: 8, side: -3, up: 1.2, ahead: 22, atUp: 0.5, fov: 52, focus: 'player' }] },
    { params: 'circuit=cape-point&vehicle=bike&weather=dry&mode=gp', race: 11, secs: 2.4,
      cam: ['side', { dist: 6, up: 0.8, lead: 0.4, fov: 46, focus: 'cornering' }] },
  ],
};

// Runs in the page before the game loads: a clock the script controls, plus camera helpers.
const PRELOAD = `(() => {
  // The game's animation frames only run when the script ticks the clock, so the slow software
  // renderer never draws a frame nobody asked for. The page is loaded with ?ts=TS: one tick of
  // 100 ms (the game's longest frame) then covers TS*0.1 s of race, so getting to the moment we want
  // takes few rendered frames. Shots and GIF frames use short ticks and free cameras.
  const realNow = performance.now.bind(performance), realRaf = requestAnimationFrame.bind(window);
  const ts = Math.max(1, +new URLSearchParams(location.search).get('ts') || 1);
  let now = realNow(), queue = [];
  performance.now = () => now;
  window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
  const present = (n) => new Promise((r) => { const f = () => (--n <= 0 ? r() : realRaf(f)); realRaf(f); });
  const tick = (realMs) => { now += realMs; window.__cap.cam && window.__cap.cam(realMs * ts / 1000); const q = queue; queue = []; for (const cb of q) cb(now); };
  window.__cap = {
    cam: null,
    // advance the race by secs of game time, in the largest steps the game allows
    async run(secs) { const per = 0.1 * ts; for (let t = 0; t < secs - 1e-6; t += per) { tick(Math.min(per, secs - t) / ts * 1000); await present(1); } },
    // advance exactly gameMs of game time, then let the compositor present the frame
    async step(gameMs) { tick(gameMs / ts); await present(2); },
    settle: () => present(3),
  };
})();`;

// Camera functions, evaluated in the page. Each returns a function(dt) that calls __apex.view.
const CAMS = {
  // the game's own chase camera (src/main.js updateCamera), without its smoothing, which runs on wall-clock time
  game: () => `(() => (dt) => {
    const c = __apex.player, bike = c.kind === 'bike', fx = Math.cos(c.h), fz = Math.sin(c.h);
    const x = c.x + fx * c.v * dt, z = c.z + fz * c.v * dt, back = bike ? 5.5 : 7;
    __apex.view([x - fx * back, bike ? 2.0 : 2.2, z - fz * back], [x + fx * 6, 1.0, z + fz * 6], 62 + Math.max(0, c.v) * 0.17);
  })()`,
  // follows a car from behind and to the side, low down; predicted one step ahead so it does not lag
  chase: (o) => `(() => {
    const o = ${JSON.stringify(o)};
    const pick = () => __apex.player;
    return (dt) => {
      const c = pick(); const fx = Math.cos(c.h), fz = Math.sin(c.h), sx = -fz, sz = fx;
      const x = c.x + fx * c.v * dt, z = c.z + fz * c.v * dt;
      __apex.view([x - fx * o.back + sx * o.side, o.up, z - fz * o.back + sz * o.side],
                  [x + fx * o.ahead, o.atUp, z + fz * o.ahead], o.fov);
    };
  })()`,
  // beside the player, looking across at it; good for bikes leaning in a corner
  side: (o) => `(() => {
    const o = ${JSON.stringify(o)};
    return (dt) => {
      const c = __apex.player; const fx = Math.cos(c.h), fz = Math.sin(c.h);
      const x = c.x + fx * c.v * dt, z = c.z + fz * c.v * dt;
      const turn = Math.sign(c.steer || c.yawRate || 1);   // look from the outside of the corner
      const sx = -fz * turn, sz = fx * turn;
      __apex.view([x + sx * o.dist + fx * o.lead, o.up, z + sz * o.dist + fz * o.lead], [x - fx * 0.3, 0.55, z - fz * 0.3], o.fov);
    };
  })()`,
  // fixed camera in front of the grandstand at the start, looking back across the crowd at the field
  grandstand: (o) => `(() => {
    const o = ${JSON.stringify(o)};
    const T = __apex.T, i = 0;
    const tx = T.tx[i], tz = T.tz[i];
    return () => {
      const c = __apex.cars.reduce((a, b) => (b.laps + b.s / T.L > a.laps + a.s / T.L ? b : a));
      const fx = Math.cos(c.h), fz = Math.sin(c.h);
      const px = c.x + fx * 40, pz = c.z + fz * 40;
      __apex.view([px + fz * 9, 2.2, pz - fx * 9], [c.x - fx * 30 - fz * 14, 3.5, c.z - fz * 30 + fx * 14], o.fov);
    };
  })()`,
};

// ---------------------------------------------------------------- Chrome
const PORT = 9400 + Math.floor(Math.random() * 500);
const prof = mkdtempSync(join(tmpdir(), 'apex-capture-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`,
  '--mute-audio', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} ; setTimeout(() => rmSync(prof, { recursive: true, force: true }), 300); };
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup(); process.exit(130); });

let targets;
for (let k = 0; k < 60; k++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {}
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let msgId = 0; const pending = new Map(); const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++msgId; if (process.env.VERBOSE > 1) log('>', method, JSON.stringify(params).slice(0, 90)); pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(`${expression.slice(0, 80)}: ${r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text}`);
  return r.result?.result?.value;
};
const waitFor = async (expr, secs) => { for (let t = 0; t < secs * 5; t++) { if (await ev(expr).catch(() => false)) return true; await sleep(200); } return false; };
const screenshot = async (format = 'jpeg', quality = 90, width = W, height = H) =>
  Buffer.from((await send('Page.captureScreenshot', { format, quality, clip: { x: 0, y: 0, width, height, scale: 1 } })).result.data, 'base64');

await send('Runtime.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: PRELOAD });

const setSize = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });

// Load a race, wait for the lights, run `race` game seconds, set the camera. Renders small while advancing.
async function prepare({ params, race, hud, setup, cam, title, quality }) {
  // grid=back: straight to the race (the menu's default Start is a qualifying lap)
  const url = `${BASE}?autostart&auto&laps=3&ts=${TS}&quality=${quality || QUALITY}&seed=7&grid=back&${params}`;
  await setSize(320, 160);
  await send('Page.navigate', { url });
  if (!(await waitFor('!!window.__apex && !!window.__cap', 30))) throw new Error(`game did not boot: ${url}`);
  if (process.env.VERBOSE) log('booted', await ev('__apex.state'));
  // lights: run game time until the race is on
  for (let k = 0; k < 40 && (await ev('__apex.state')) !== 'race'; k++) await ev('__cap.run(1)');
  if (process.env.VERBOSE) log('lights out');
  if (process.env.VERBOSE) log('state', await ev('__apex.state'));
  if (setup) await ev(setup);
  await ev(`__cap.run(${race})`);
  if (process.env.VERBOSE) log('race on', race, 's');
  await ev(`document.getElementById('hud').style.visibility = '${hud ? 'visible' : 'hidden'}';
    for (const id of ['keys', 'dbg']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }`);
  if (title) await ev(TITLE_CARD);
  // stills from a free camera: no speed blur (it streaks toward the game camera's vanishing point, which a posed
  // chase or side camera does not share); HUD shots keep the game's own look
  await ev(`__apex.post && (__apex.post.noBlur = ${!hud})`);
  await ev(cam ? `__cap.cam = ${CAMS[cam[0]](cam[1])}` : `__cap.cam = null`);
  await setSize(W, H);
  await ev('__cap.settle()');   // let the game's resize handler run first: resizing clears the canvas
  await ev('__cap.step(16)'); await ev('__cap.settle()');
}

const TITLE_CARD = `(() => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:99;display:flex;flex-direction:column;justify-content:flex-end;padding:0 64px 54px;' +
    'background:linear-gradient(90deg,rgba(0,0,0,.72) 0%,rgba(0,0,0,.35) 45%,rgba(0,0,0,0) 70%);font-family:system-ui,-apple-system,sans-serif;color:#fff';
  d.innerHTML = '<div style="font-size:92px;font-weight:900;font-style:italic;letter-spacing:-2px;line-height:1">APEX LINE</div>' +
    '<div style="font-size:30px;font-weight:600;margin-top:14px;opacity:.95">3D racing in the browser</div>' +
    '<div style="font-size:22px;margin-top:10px;opacity:.85">18 circuits on Earth and in space · cars, superbikes, trucks · rain · Arcade</div>';
  document.body.appendChild(d);
})()`;

const want = (n) => !ONLY || ONLY.includes(n);
mkdirSync(join(OUT, 'shots'), { recursive: true });

try {
  for (const s of SHOTS.filter((s) => want(s.name))) {
    const t0 = Date.now();
    await prepare(s);
    if (s.fire) { await ev('__apex.fire()'); await ev('__cap.run(0.25)'); await ev('__cap.step(16)'); }
    const jpg = await screenshot('jpeg', 90);
    writeFileSync(join(OUT, s.file), jpg);
    log(`${s.file}  ${(jpg.length / 1024).toFixed(0)} KB  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }

  if (want('gif')) {
    const t0 = Date.now();
    const frameDir = mkdtempSync(join(tmpdir(), 'apex-frames-'));
    const gw = GIF.width, gh = Math.round(gw * H / W);
    let n = 0;
    for (const clip of GIF.clips) {
      await prepare(clip);
      await ev('__cap.settle()');   // frames are captured at full size so the HUD keeps its proportions, then scaled down
      const count = Math.min(+flag('gif-frames') || Infinity, Math.round(clip.secs * GIF.fps));   // --gif-frames=N: quick smoke test
      for (let k = 0; k < count; k++) {
        await ev(`__cap.step(${1000 / GIF.fps})`);
        writeFileSync(join(frameDir, `f${String(n++).padStart(4, '0')}.png`), await screenshot('png'));
      }
      log(`gif clip ${clip.params}: ${count} frames`);
    }
    const out = join(OUT, GIF.file);
    if (GIF_ENCODER === 'ffmpeg') {
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(GIF.fps), '-i', join(frameDir, 'f%04d.png'),
        '-filter_complex', '[0:v]scale=' + gw + ':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
        '-loop', '0', out], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('ffmpeg failed');
    } else {
      const frames = [];
      for (let k = 0; k < n; k++) frames.push(shrink(decodePng(readFileSync(join(frameDir, `f${String(k).padStart(4, '0')}.png`))), W, H, W / gw));
      writeFileSync(out, encodeGif(frames, gw, gh, Math.round(100 / GIF.fps)));
    }
    rmSync(frameDir, { recursive: true, force: true });
    if (statSync(out).size > 6 * 1048576) log(`WARNING: ${GIF.file} is over 6 MB; lower GIF.width, the clip lengths or max_colors`);
    log(`${GIF.file}  ${n} frames  ${(statSync(out).size / 1048576).toFixed(2)} MB  (${GIF_ENCODER})  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  const fatal = errors.filter((e) => !/AudioContext|GPU stall|PCFSoft/.test(String(e)));
  if (fatal.length) log('page errors:', fatal.slice(0, 3).join(' | '));
} finally {
  ws.close();
  cleanup();
}

// box-filter an RGB frame down by an integer factor
function shrink(px, w, h, f) {
  if (f === 1) return px;
  const ow = Math.floor(w / f), oh = Math.floor(h / f), out = new Uint8Array(ow * oh * 3), n = f * f;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) for (let c = 0; c < 3; c++) {
    let sum = 0;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) sum += px[((y * f + dy) * w + x * f + dx) * 3 + c];
    out[(y * ow + x) * 3 + c] = Math.round(sum / n);
  }
  return out;
}

// ---------------------------------------------------------------- PNG decode (8-bit RGB/RGBA, non-interlaced)
function decodePng(buf) {
  let p = 8, w = 0, h = 0, type = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), kind = buf.toString('ascii', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]; if (data[8] !== 8 || data[12]) throw new Error('unsupported PNG'); }
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    p += 12 + len;
  }
  const bpp = type === 6 ? 4 : type === 2 ? 3 : 0; if (!bpp) throw new Error('unsupported PNG colour type');
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, px = new Uint8Array(w * h * 3);
  let prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = row[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) { px[(y * w + x) * 3] = cur[x * bpp]; px[(y * w + x) * 3 + 1] = cur[x * bpp + 1]; px[(y * w + x) * 3 + 2] = cur[x * bpp + 2]; }
    [prev, cur] = [cur, prev];
  }
  return px;
}

// ---------------------------------------------------------------- GIF encode (one global median-cut palette, ordered dither, LZW)
function encodeGif(frames, w, h, delayCs) {
  // palette: median cut over a 5-bit-per-channel histogram of every 7th pixel of every frame
  const hist = new Map();
  for (const f of frames) for (let i = 0; i < f.length; i += 21) {
    const k = ((f[i] >> 3) << 10) | ((f[i + 1] >> 3) << 5) | (f[i + 2] >> 3); hist.set(k, (hist.get(k) || 0) + 1);
  }
  let boxes = [[...hist.entries()].map(([k, n]) => [(k >> 10) & 31, (k >> 5) & 31, k & 31, n])];
  while (boxes.length < 256) {
    let bi = -1, best = 0, ch = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) { let lo = 31, hi = 0; for (const e of b) { lo = Math.min(lo, e[c]); hi = Math.max(hi, e[c]); } const n = b.reduce((s, e) => s + e[3], 0); const score = (hi - lo) * Math.sqrt(n); if (score > best) { best = score; bi = i; ch = c; } }
    });
    if (bi < 0) break;
    const b = boxes[bi].sort((x, y) => x[ch] - y[ch]); const total = b.reduce((s, e) => s + e[3], 0);
    let acc = 0, cut = 1; for (; cut < b.length - 1; cut++) { acc += b[cut - 1][3]; if (acc >= total / 2) break; }
    boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
  }
  const pal = boxes.map((b) => { const n = b.reduce((s, e) => s + e[3], 0); return [0, 1, 2].map((c) => Math.round(b.reduce((s, e) => s + e[c] * e[3], 0) / n * 8.226)); });
  while (pal.length < 256) pal.push([0, 0, 0]);
  const lut = new Int16Array(32768).fill(-1);
  const nearest = (r, g, b) => {
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3); if (lut[k] >= 0) return lut[k];
    let bi = 0, bd = Infinity; for (let i = 0; i < 256; i++) { const p = pal[i], d = (p[0] - r) ** 2 * 2 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 3; if (d < bd) { bd = d; bi = i; } }
    return (lut[k] = bi);
  };
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const bytes = [];
  const push = (...a) => bytes.push(...a), u16 = (v) => push(v & 255, v >> 8);
  push(...Buffer.from('GIF89a')); u16(w); u16(h); push(0xf7, 0, 0);
  for (const p of pal) push(p[0], p[1], p[2]);
  push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0);
  for (const f of frames) {
    const idx = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, d = (bayer[(y & 3) * 4 + (x & 3)] - 7.5) * 1.6;
      const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
      idx[i] = nearest(cl(f[i * 3] + d), cl(f[i * 3 + 1] + d), cl(f[i * 3 + 2] + d));
    }
    push(0x21, 0xf9, 4, 0, delayCs & 255, delayCs >> 8, 0, 0);
    push(0x2c); u16(0); u16(0); u16(w); u16(h); push(0);
    const lzw = lzwEncode(idx, 8);
    push(8); for (let i = 0; i < lzw.length; i += 255) { const c = lzw.subarray(i, i + 255); push(c.length); for (const b of c) bytes.push(b); }
    push(0);
  }
  push(0x3b);
  return Buffer.from(bytes);
}
function lzwEncode(idx, minSize) {
  const clear = 1 << minSize, eoi = clear + 1, out = [];
  let size = minSize + 1, next = eoi + 1, dict = new Map(), bitBuf = 0, bitLen = 0;
  const emit = (code) => { bitBuf |= code << bitLen; bitLen += size; while (bitLen >= 8) { out.push(bitBuf & 255); bitBuf >>>= 8; bitLen -= 8; } };
  emit(clear);
  let cur = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i], key = cur * 4096 + k, hit = dict.get(key);
    if (hit !== undefined) { cur = hit; continue; }
    emit(cur);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); size = minSize + 1; next = eoi + 1; }
    cur = k;
  }
  emit(cur); emit(eoi);
  if (bitLen > 0) out.push(bitBuf & 255);
  return Uint8Array.from(out);
}
