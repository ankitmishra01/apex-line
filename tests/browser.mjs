// Browser smoke test over the Chrome DevTools Protocol (needs Chrome and a local server).
//   python3 -m http.server 8742 &   then   node tests/browser.mjs [outdir]
// Screenshots (t1..t5-*.png) go to outdir, or to a fresh temp dir (printed) so they never land in the repo.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.URL || 'http://localhost:8742/?debug&ts=4';
const OUT = process.argv[2] || mkdtempSync(join(tmpdir(), 'apex-shots-'));
console.log(`screenshots: ${OUT}`);
const PORT = 9333 + Math.floor(Math.random() * 500);
const prof = mkdtempSync(join(tmpdir(), 'apex-chrome-'));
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
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, name), Buffer.from(r.result.data, 'base64'));
};
const key = (type, code, keyName, keyCode) => send('Input.dispatchKeyEvent', { type, code, key: keyName, windowsVirtualKeyCode: keyCode });
// Waits are in seconds at normal speed; LOAD (set below) stretches them on an overloaded machine.
let LOAD = 1;
const waitFor = async (expr, secs) => { for (let t = 0; t < secs * 5 * LOAD; t++) { if (await ev(expr)) return true; await sleep(200); } return false; };

await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate', { url: URL });
check(await waitFor('!!window.__apex', 15), 'game boots and exposes the test hook');
// Load factor: sample rAF intervals for 2 s. The game clamps each frame's sim time to 0.1 s, so frames
// slower than 100 ms slow the race in wall time by interval / 100 ms; stretch the waits by that, max 4x.
{
  const r = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `new Promise((res) => {
    const iv = []; let prev = performance.now(); const t0 = prev;
    const tick = (now) => { iv.push(now - prev); prev = now; if (now - t0 < 2000) requestAnimationFrame(tick); else res(iv); };
    requestAnimationFrame(tick);
  })` });
  // Mean, not median: under heavy load frames arrive in bursts (a few ms apart, then seconds of nothing).
  const iv = r.result?.result?.value || [];
  const mean = iv.length ? iv.reduce((x, y) => x + y, 0) / iv.length : 400;
  const fm = await ev('__apex.quality && __apex.quality.frameMs');
  LOAD = Math.min(4, Math.max(1, mean / 100));
  console.log(`load factor ${LOAD.toFixed(2)} (mean rAF interval ${mean.toFixed(0)} ms over ${iv.length} frames, frameMs ${typeof fm === 'number' ? fm.toFixed(0) : '?'})`);
}
await shot('t1-menu.png');

// QUALI: the default Start is a qualifying lap: one timed lap alone (the computer drives it here), the table,
// then the race from the grid the times set.
await ev('__apex.start(1)');
check(await waitFor(`__apex.quali && __apex.quali.phase === 'lap'`, 20), 'qualifying: the flying lap starts (default Start option)');
check((await ev('__apex.cars.length')) === 1 && (await ev(`!document.getElementById('qbar').classList.contains('hidden')`)), 'qualifying: you alone on track, Qualifying banner up');
await ev('__apex.setAuto(true)');
check(await waitFor('__apex.player.laps >= 0', 30), 'qualifying: over the line, the lap clock runs');
await sleep(1500); await shot('t1b-quali.png');
// Short cut for slow machines: put the car 150 m before the line (lap check armed) so the real finish path runs
// without waiting out a whole lap. The time is short, so you usually take pole here.
await ev(`(() => { const T = __apex.T, p = __apex.player, i = (T.n - Math.round(150 / T.ds)) % T.n;
  Object.assign(p, { x: T.px[i], z: T.pz[i], h: T.ang[i], idx: i, s: T.s[i], prevS: T.s[i], lat: 0, vy: 0, yawRate: 0, check: true }); })()`);
check(await waitFor(`__apex.quali && __apex.quali.phase === 'table'`, 150), 'qualifying: lap done, the qualifying table shows');
{
  const q = await ev('__apex.quali');
  const rows = await ev(`document.querySelectorAll('#q-body tr:not(.head)').length`);
  check(q && q.times.length === 12 && q.times.every((t, k) => t > (k === 11 ? 0 : 20) && t < 600) && rows === 12, `qualifying: 12 times in the table (you ${q && q.time && q.time.toFixed(3)} s, slot ${q && q.slots[11] + 1})`);
  check(await ev(`!!document.querySelector('#q-body tr:not(.head) .fl') && !!document.querySelector('#q-body tr.me')`), 'qualifying: pole called out, your row highlighted');
  await shot('t1c-quali-table.png');
  await ev('__apex.setAuto(false)');
  await ev(`document.getElementById('q-go').click()`);
  check(await waitFor(`__apex.state === 'countdown'`, 10), 'Start the race: the countdown begins');
  const slot = await ev(`(() => { const L = __apex.T.L, pr = (c) => c.laps * L + c.s; return [...__apex.cars].sort((a, b) => pr(b) - pr(a)).indexOf(__apex.player); })()`);
  check(slot === q.slots[11], `you start where you qualified (grid position ${slot + 1}, qualified ${q.slots[11] + 1})`);
  const boxes = await ev(`__apex.cars.map((c) => c.box).join()`);
  check(boxes === '0,1,2,3,4,5,6,7,8,9,10,11', 'pit boxes stay with the teams, not the grid slots');
  // The short-cut lap puts you on pole; the driving checks below steer hard across the grid, so run the race
  // itself from the back as before (Start: Back of grid).
  await ev(`__apex.setGrid('back')`); await ev('__apex.start(1)');
  check(await waitFor(`__apex.state === 'countdown' && __apex.cars.length === 12`, 10) &&
    (await ev(`(() => { const L = __apex.T.L, pr = (c) => c.laps * L + c.s; return [...__apex.cars].sort((a, b) => pr(b) - pr(a)).indexOf(__apex.player); })()`)) === 11, 'Back of grid: you start last');
}
// Human driving: hold throttle from the start.
check(await waitFor(`__apex.state === 'race'`, 20), 'start lights go out and the race begins');
check((await ev('__apex.cars.length')) === 12, `full field of 12 on the grid (${await ev('__apex.cars.length')})`);
if (/quality=low/.test(URL)) {
  const lod = await ev('__apex.lod');
  check(lod && lod.shadows <= 4, `Low graphics: only the nearest vehicles cast shadows (${JSON.stringify(lod)})`);
}
await key('keyDown', 'ArrowUp', 'ArrowUp', 38);
check(await waitFor('__apex.player.v > 25', 15), 'holding the throttle accelerates the player car');
await shot('t2-chase.png');
await key('keyDown', 'ArrowRight', 'ArrowRight', 39);
await ev('window.__h0 = __apex.player.h');
const turned = await waitFor('Math.abs(Math.atan2(Math.sin(__apex.player.h - __h0), Math.cos(__apex.player.h - __h0))) > 0.05', 10);
check(turned, `steering right changes heading (${(await ev('__apex.player.h - __h0')).toFixed(3)} rad)`);
await key('keyUp', 'ArrowRight', 'ArrowRight', 39);
await key('keyUp', 'ArrowUp', 'ArrowUp', 38);
await ev(`__apex.setCam('cockpit')`); await sleep(800); await shot('t3-cockpit.png');
await ev(`__apex.setCam('chase')`);

// Hand the car to the computer and let the 1-lap race finish.
await ev('__apex.setAuto(true)');
await sleep(4000); await shot('t4-racing.png');
check(await waitFor(`__apex.state === 'done'`, 240), 'race finishes and the results screen shows');
// Arcade spreads the field, so the results can show before every car is home: check all are racing.
const prog = await ev('__apex.cars.map(c => +(c.laps + c.s / __apex.T.L).toFixed(2))');
check(prog.every((p) => p > 0.3), `every car got well into the lap (${prog})`);
// A car recovering from a crash can be slow for a moment, so judge over a window: stuck = stays under
// 3 m/s AND gains under 5 m of track progress (laps * L + s) for 4 s (scaled by LOAD) after the results show.
{
  const snap = () => ev(`__apex.cars.map((c, idx) => ({ idx, name: c.name, finished: !!c.finished, v: c.v,
    prog: (c.laps + c.s / __apex.T.L) * __apex.T.L, crashType: c.crashType ?? null, fallenT: c.fallenT ?? null }))`);
  const first = await snap();
  const watch = new Map(first.filter((c) => !c.finished).map((c) => [c.idx, { ...c, p0: c.prog, maxP: c.prog, maxV: Math.abs(c.v) }]));
  const end = Date.now() + 4000 * LOAD;
  while (Date.now() < end) {
    await sleep(200);
    for (const c of await snap()) {
      const w = watch.get(c.idx); if (!w) continue;
      w.maxP = Math.max(w.maxP, c.prog); w.maxV = Math.max(w.maxV, Math.abs(c.v));
      Object.assign(w, { v: c.v, prog: c.prog, crashType: c.crashType, fallenT: c.fallenT, finished: w.finished || c.finished });
    }
  }
  const stuck = [...watch.values()].filter((w) => !w.finished && w.maxV < 3 && w.maxP - w.p0 < 5);
  for (const w of stuck) console.log(`  stuck: idx ${w.idx} ${w.name} progress ${w.prog.toFixed(1)} m (+${(w.maxP - w.p0).toFixed(1)}), v ${w.v.toFixed(2)}, crashType ${w.crashType}, fallenT ${w.fallenT == null ? '-' : w.fallenT.toFixed(2)}`);
  check(stuck.length === 0, `no unfinished car is stuck when the results show (${watch.size} watched for ${(4 * LOAD).toFixed(1)} s)`);
}
check((await ev('__apex.cars.filter(c => c.laps >= 1).length')) >= 1, 'at least the winner finished');
check(await ev(`!document.getElementById('results').classList.contains('hidden')`), 'results table is visible');
await shot('t5-results.png');
// RESULTS: cars still racing show as running (not frozen with a made-up gap), the table fills in as they finish,
// and the championship waits for the final order
{
  const rows = () => ev(`[...document.querySelectorAll('#results-body tr:not(.head)')].map(r => r.innerText.replace(/\\s+/g, ' '))`);
  const unfinished = await ev('__apex.cars.filter(c => !c.finished).length');
  const r0 = await rows();
  const running = r0.filter((t) => /Running, lap/.test(t)).length;
  check(r0.length === 12 && (unfinished === 0 ? running === 0 : running >= 1 && running <= unfinished),
    `results: ${r0.length} rows, ${running} shown running while ${unfinished} cars are still out`);
  if (unfinished) check(!(await ev('__apex.resultsFinal')), 'results: not final while cars are still out');
  check(await waitFor('__apex.resultsFinal', 90), 'results become final (every car home, or 45 s after you finish)');
  const r1 = await rows();
  check(r1.length === 12 && r1.every((t) => !/Running/.test(t)), 'final results: every row classified (time, laps down or not classified)');
  await shot('t6-results-final.png');
}
const fatal = errors.filter((e) => !/AudioContext|GPU stall|PCFSoft/.test(String(e)));
check(fatal.length === 0, `no page errors${fatal.length ? ': ' + fatal.slice(0, 3).join(' | ') : ''}`);

ws.close(); chrome.kill();
await sleep(300); try { rmSync(prof, { recursive: true, force: true }); } catch {}   // temp profile removed
process.exit(fails ? 1 : 0);
