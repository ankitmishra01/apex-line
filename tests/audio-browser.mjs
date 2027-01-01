// Audio checks in headless Chrome over CDP (needs Chrome and a local server):
//   python3 -m http.server 8742 &   then   node tests/audio-browser.mjs
// Part A renders the real graph in an OfflineAudioContext: f0 peak per class, rpm ramp, upshift dip,
// Doppler pass-by drop, and muted output RMS exactly 0. Part B plays the game: no AudioContext exists
// before M; after M the engine fundamental tracks rpm and drops at each upshift; squeal rises in a slide;
// pause is silent. Chrome runs with --mute-audio (audio is still processed; read via __apex.audioProbe).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.BASE || 'http://localhost:8742/';
const PORT = 9333 + Math.floor(Math.random() * 500);
const prof = mkdtempSync(join(tmpdir(), 'apex-audio-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1280,760',
  '--mute-audio', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

let targets;
for (let k = 0; k < 50; k++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value).join(' '));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
const key = (type, code, keyName, keyCode) => send('Input.dispatchKeyEvent', { type, code, key: keyName, windowsVirtualKeyCode: keyCode });
const tap = async (code, k, kc) => { await key('keyDown', code, k, kc); await sleep(60); await key('keyUp', code, k, kc); };
const waitFor = async (expr, secs) => { for (let t = 0; t < secs * 5; t++) { if (await ev(expr)) return true; await sleep(200); } return false; };

try {
  await send('Runtime.enable'); await send('Page.enable');
  // count every AudioContext the page creates (before any game code runs)
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__ac = [];
    for (const name of ['AudioContext', 'webkitAudioContext']) {
      const AC = window[name]; if (!AC) continue;
      window[name] = class extends AC { constructor(...a) { super(...a); window.__ac.push(this); } };
    }` });

  // ---------------- Part A: offline renders ----------------
  await send('Page.navigate', { url: BASE + 'index.html?audiotest' });
  await waitFor('document.readyState === "complete"', 15);
  const A = await ev(`(async () => {
    const { Engine, AUDIO_PROFILES, firingHz } = await import('/src/audio.js');
    const { Sfx, dopplerCents } = await import('/src/sfx.js');
    const SR = 48000;
    const goertzel = (x, f, a = 0, b = x.length) => { const w = 2 * Math.PI * f / SR, c = 2 * Math.cos(w); let s1 = 0, s2 = 0;
      for (let i = a; i < b; i++) { const s = x[i] + c * s1 - s2; s2 = s1; s1 = s; } return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)); };
    const peakNear = (x, f, lo, hi, a, b) => { let best = 0, bf = 0; for (let k = lo; k <= hi; k += 0.0025) { const g = goertzel(x, f * k, a, b); if (g > best) { best = g; bf = f * k; } } return bf; };
    const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
    // render with per-frame updates (OfflineAudioContext.suspend every 1/60 s)
    async function render(secs, setup, frame) {
      const ctx = new OfflineAudioContext(1, Math.round(SR * secs), SR);
      const eng = new Engine({ ctx }); const st = setup(eng, ctx) || {};
      const step = 1 / 60;
      for (let t = step; t < secs; t += step) ctx.suspend(Math.round(t * SR / 128) * 128 / SR).then(() => { frame(eng, ctx.currentTime, st); ctx.resume(); });
      frame(eng, 0, st);
      const buf = await ctx.startRendering();
      return { x: buf.getChannelData(0), st, eng };
    }
    const out = { classes: {} };
    // 1. fixed rpm per class: spectral peak at f0 (±3%)
    for (const [kind, rpm] of [['car', 10000], ['bike', 12000], ['truck', 1800]]) {
      const r = await render(1.2, (e) => { e.setMuted(false); e.update(0, 1, true); e.updateFrom({ kind, v: 0, input: { throttle: 0 } }, 0.016); e.running = true; },
        (e) => e._drive({ rpm, load: 1, thr: 1, brake: 0, gear: 3, v: 30, dt: 1 / 60 }));
      const f0 = firingHz(rpm, AUDIO_PROFILES[kind].cyl);
      const a = Math.round(0.5 * SR), b = Math.round(1.2 * SR);
      const pk = peakNear(r.x, f0, 0.85, 1.15, a, b);
      out.classes[kind] = { f0, peak: pk, atF0: goertzel(r.x, f0, a, b), lo: goertzel(r.x, f0 * 0.85, a, b), hi: goertzel(r.x, f0 * 1.15, a, b), rms: rms(r.x, a, b) };
    }
    // 2. rpm ramp 6k -> 12k (car): measured peak rises monotonically
    {
      const r = await render(2.2, (e) => { e.setMuted(false); e.update(0, 1, true); }, (e, t) => e._drive({ rpm: 6000 + 6000 * Math.min(1, Math.max(0, (t - 0.1) / 2)), load: 1, thr: 1, brake: 0, gear: 3, v: 30, dt: 1 / 60 }));
      const peaks = [];
      for (let k = 0; k < 8; k++) { const t0 = 0.2 + k * 0.25, a = Math.round(t0 * SR), b = Math.round((t0 + 0.1) * SR); const exp = firingHz(6000 + 6000 * Math.min(1, (t0 + 0.05 - 0.1) / 2), 6); peaks.push(peakNear(r.x, exp, 0.8, 1.2, a, b)); }
      out.ramp = peaks;
    }
    // 3. upshift: gain dip at the event, and the pitch drop
    for (const kind of ['car', 'bike']) {
      const p = AUDIO_PROFILES[kind];
      const vShift = p.gears[3] * p.upAt;          // 3 -> 4
      const r = await render(1.6, (e) => { e.setMuted(false); e.update(0, 1, true); const car = { kind, v: 0, input: { throttle: 1 } };
          e.updateFrom(car, 1 / 60); for (let v = 0; v < vShift - 2; v += 0.05) e.gearbox.update(v, 1, 1 / 240); e.gearbox.drain(); e.events.length = 0; return { car, ev: null }; },
        (e, t, st) => { st.car.v = vShift - 1.5 + Math.max(0, t - 0.6) * 4; const n0 = e.events.length; e.updateFrom(st.car, 1 / 60); if (e.events.length > n0 && !st.ev) st.ev = { ...e.events[e.events.length - 1], t }; });
      const ev = r.st.ev;
      if (!ev) { out['up_' + kind] = { missing: true }; continue; }
      const ti = Math.round((ev.t) * SR), w = Math.round(p.shift.dipMs / 1000 * SR);
      const before = rms(r.x, ti - Math.round(0.1 * SR), ti - Math.round(0.01 * SR));
      // the event is applied at the next render quantum after t; search the lowest window just after it
      let minR = Infinity; for (let o = 0; o < Math.round(0.03 * SR); o += 64) minR = Math.min(minR, rms(r.x, ti + o, ti + o + Math.max(128, Math.round(w * 0.6))));
      const fB = firingHz(p.redline * p.upAt, p.cyl), fA = fB * p.gears[3] / p.gears[4];
      const pkB = peakNear(r.x, fB, 0.9, 1.1, ti - Math.round(0.25 * SR), ti - Math.round(0.02 * SR));
      const pkA = peakNear(r.x, fA, 0.9, 1.1, ti + Math.round(0.12 * SR), ti + Math.round(0.35 * SR));
      out['up_' + kind] = { t: ev.t, from: ev.from, to: ev.to, dipDb: 20 * Math.log10(minR / before), want: p.shift.dipDb, pkB, pkA, ratio: pkA / pkB, wantRatio: p.gears[3] / p.gears[4] };
    }
    // 4. muted: the whole graph (engine + sfx) renders exactly zero
    {
      const ctx = new OfflineAudioContext(2, SR, SR);
      const eng = new Engine({ ctx }); eng.update(0, 1, true);
      const sfx = new Sfx(eng, () => ({ state: 'race' }));
      const pl = { kind: 'car', x: 0, z: 0, h: 0, v: 60, s: 10, laps: 0, input: { throttle: 1 }, slipAngle: 0.2, kerb: true, player: true };
      const ai = { kind: 'car', x: 10, z: 2, h: 0, v: 70, s: 20, laps: 0, input: { throttle: 1 } };
      for (let t = 1 / 60; t < 1; t += 1 / 60) ctx.suspend(Math.round(t * SR / 128) * 128 / SR).then(() => { eng.updateFrom(pl, 1 / 60); sfx.update([pl, ai], pl, 'chase', 1 / 60); ctx.resume(); });
      eng.updateFrom(pl, 1 / 60); sfx.update([pl, ai], pl, 'chase', 1 / 60);
      const buf = await ctx.startRendering();
      let s = 0; for (let c = 0; c < 2; c++) for (const v of buf.getChannelData(c)) s += v * v;
      out.mutedRms = Math.sqrt(s / (2 * buf.length)); out.mutedBuilt = sfx.built && eng.muted;
    }
    // 5. Doppler: a 200 Hz source passes 3 m away at 80 m/s; detune from JS dopplerCents
    {
      const ctx = new OfflineAudioContext(1, 3 * SR, SR);
      const o = ctx.createOscillator(); o.frequency.value = 200; o.connect(ctx.destination);
      for (let t = 0; t < 3; t += 1 / 60) { const x = -120 + 80 * t, d = Math.hypot(x, 3), vr = -(80 * x) / d; o.detune.setTargetAtTime(dopplerCents(vr), t, 0.03); }
      o.start();
      const buf = await ctx.startRendering(), x = buf.getChannelData(0);
      const f1 = peakNear(x, 200, 1.0, 1.5, Math.round(0.1 * SR), Math.round(0.5 * SR));
      const f2 = peakNear(x, 200, 0.7, 1.0, Math.round(2.5 * SR), Math.round(2.9 * SR));
      out.doppler = { f1, f2, semis: 12 * Math.log2(f1 / f2) };
    }
    return out;
  })()`);
  for (const [k, c] of Object.entries(A.classes)) {
    check(Math.abs(c.peak / c.f0 - 1) <= 0.03 && c.atF0 > c.lo && c.atF0 > c.hi, `${k}: rendered peak ${c.peak.toFixed(1)} Hz at f0 ${c.f0} Hz (±3%), above ±15% neighbours`);
  }
  check(A.ramp.every((f, i) => i === 0 || f > A.ramp[i - 1]), `car rpm ramp 6k->12k: peak rises monotonically (${A.ramp.map((f) => f.toFixed(0)).join(' ')} Hz)`);
  for (const k of ['car', 'bike']) {
    const u = A['up_' + k];
    if (!u || u.missing) { check(false, `${k}: upshift event rendered`); continue; }
    check(u.dipDb <= u.want * 0.5 && u.dipDb >= u.want * 1.6 - 6, `${k}: upshift ${u.from}->${u.to} RMS dip ${u.dipDb.toFixed(1)} dB (class ${u.want} dB)`);
    check(Math.abs(u.ratio / u.wantRatio - 1) < 0.05, `${k}: pitch after the upshift x${u.ratio.toFixed(3)} (gear ratio ${u.wantRatio.toFixed(3)})`);
  }
  check(A.mutedBuilt && A.mutedRms === 0, `muted: engine + sfx graph renders RMS exactly 0 (${A.mutedRms})`);
  check(A.doppler.semis >= 7 && A.doppler.semis <= 9, `Doppler pass-by at 80 m/s: ${A.doppler.semis.toFixed(2)} semitone drop (${A.doppler.f1.toFixed(1)} -> ${A.doppler.f2.toFixed(1)} Hz)`);

  // ---------------- Part B: in game ----------------
  await send('Page.navigate', { url: BASE + '?autostart&laps=3&grid=back' });
  check(await waitFor('!!window.__apex && __apex.state === "race"', 150), 'game boots and the race starts (autostart, no gesture)');
  await ev('__apex.setAuto(true)');
  await waitFor('__apex.player.v > 20', 60);
  check(await ev('window.__ac.length === 0'), 'racing before M: no AudioContext created');
  check(await ev('!!__apex.audioProbe && __apex.audioProbe().ctx === null && __apex.audioProbe().muted === true'), 'audioProbe: muted, no context');
  await tap('KeyM', 'm', 77);
  check(await waitFor('window.__ac.length === 1 && __ac[0].state === "running"', 5), 'M (user gesture): one AudioContext, running');
  // follow the fundamental for ~14 s of racing
  const samples = [];
  for (let i = 0; i < 200; i++) { samples.push(await ev('(() => { const p = __apex.audioProbe(); return { g: p.gear, f0: p.f0, pk: p.peakHz, db: p.peakDb, rpm: p.rpm, v: __apex.player.v }; })()')); await sleep(100); }
  const live = samples.filter((s) => s.f0 > 150 && s.db > -110);
  const tracked = live.filter((s) => Math.abs(s.pk / s.f0 - 1) < 0.06);
  check(live.length > 50 && tracked.length / live.length >= 0.7, `engine fundamental tracks rpm: ${tracked.length}/${live.length} samples within 6% of f0`);
  // launch again from low speed so the gearbox climbs through the gears; compare the measured peak
  // just before each upshift with one taken >= 0.3 s after it (the FFT window is ~170 ms)
  await ev('__apex.player.v = 6');
  const climb = [];
  for (let i = 0; i < 120; i++) { climb.push(await ev('(() => { const p = __apex.audioProbe(); return { g: p.gear, pk: p.peakHz, f0: p.f0 }; })()')); await sleep(80); }
  const ups = [];
  for (let i = 1; i < climb.length - 4; i++) if (climb[i].g === climb[i - 1].g + 1 && climb[i + 4].g === climb[i].g && climb[i - 1].pk && climb[i + 4].pk) ups.push([climb[i - 1].pk, climb[i + 4].pk]);
  const drops = ups.filter(([a, b]) => b < a);
  check(ups.length >= 2 && drops.length / ups.length >= 0.7, `fundamental drops at upshifts: ${drops.length}/${ups.length} (${ups.map(([a, b]) => `${a.toFixed(0)}->${b.toFixed(0)}`).join(', ')})`);
  // squeal rises in a slide: compare a straight cruise with a forced slide
  const base = await ev('__apex.audioProbe().squealRms');
  const slide = await ev(`new Promise((res) => { const p = __apex.player; let n = 0, max = 0, lv = 0;
    const id = setInterval(() => { if (p.v > 10) p.vy = 0.25 * p.v; const q = __apex.audioProbe(); max = Math.max(max, q.squealRms); lv = Math.max(lv, q.levels.squeal || 0); if (++n > 120) { clearInterval(id); res({ max, lv }); } }, 30); })`);
  check(slide.lv > 0.3 && slide.max > Math.max(1e-4, base * 3), `slide: squeal gain ${slide.lv.toFixed(2)}, squeal RMS ${base.toExponential(1)} -> ${slide.max.toExponential(1)}`);
  // pause -> silent (master gated), unpause -> audible
  await tap('KeyP', 'p', 80);
  check(await waitFor('__apex.audioProbe().active === false', 10), 'pause: audio gated silent');
  await tap('KeyP', 'p', 80);
  check(await waitFor('__apex.audioProbe().active === true && __ac.length === 1', 10), 'unpause: audible again, still one context');
  const nodes = await ev('__apex.audioProbe().nodes');
  check(nodes <= 80, `persistent nodes in game: ${nodes} <= 80`);
  await tap('KeyM', 'm', 77);
  check(await waitFor('__ac[0].state === "suspended"', 10), 'M again: context suspended');
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  check(false, `probe threw: ${e.message}`);
} finally {
  chrome.kill();
  await sleep(500);
  rmSync(prof, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} check(s) failed` : '\nAll audio browser checks passed');
process.exit(fails ? 1 : 0);
