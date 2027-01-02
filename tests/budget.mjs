// PERF: triangle budget over the Chrome DevTools Protocol (needs Chrome and a local server).
//   python3 -m http.server 8742 &   then   node tests/budget.mjs [low|medium] [circuit,circuit...]
// Loads every circuit, Earth and space, at the given graphics level, starts a race with the computer
// driving, and reads renderer.info triangles (main view + shadow pass) a few seconds after the start, when the
// whole field is in view. Fails if any circuit is over TRI_BUDGET (src/quality.js).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CIRCUITS } from '../src/circuits.js';
import { TRI_BUDGET } from '../src/quality.js';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = (process.env.URL || 'http://localhost:8742/').replace(/\?.*$/, '');
const Q = process.argv[2] || 'low';
const only = process.argv[3] ? process.argv[3].split(',') : null;
const ids = CIRCUITS.map((c) => c.id).filter((id) => !only || only.includes(id));   // space circuits too (QA: Meridian Station)
const CAP = TRI_BUDGET[Q];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

async function measure(id, box = {}) {
  const PORT = 9333 + Math.floor(Math.random() * 500);
  mkdirSync(tmpdir(), { recursive: true });
  const prof = mkdtempSync(join(tmpdir(), 'apex-budget-'));
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`,
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1280,760',
    '--mute-audio', 'about:blank'], { stdio: 'ignore' });
  box.kill = () => { chrome.kill('SIGKILL'); setTimeout(() => rmSync(prof, { recursive: true, force: true }), 1000); };
  try {
    let targets;
    for (let k = 0; k < 75; k++) {
      try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {}
      await sleep(200);
    }
    const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let n = 0; const pending = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params = {}) => new Promise((r) => { const i = ++n; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    await send('Runtime.enable');
    await send('Page.navigate', { url: `${BASE}?circuit=${id}&grid=back` });
    for (let t = 0; t < 150 && !(await ev('!!window.__apex')); t++) await sleep(200);
    await ev(`__apex.load('${id}')`);
    await ev(`__apex.setQuality('${Q}')`); await sleep(1000);
    await ev('__apex.setAuto(true)'); await ev('__apex.start(1)');
    for (let t = 0; t < 150 && (await ev('__apex.state')) !== 'race'; t++) await sleep(200);
    await sleep(3000);
    let max = 0;
    for (let k = 0; k < 3; k++) {
      const t = await ev(`new Promise(res => { const i = __apex.renderer.info; requestAnimationFrame(() => { i.autoReset = false; i.reset(); requestAnimationFrame(() => { const t = i.render.triangles; i.autoReset = true; res(t); }); }); })`);
      max = Math.max(max, t || 0);
      await sleep(700);
    }
    ws.close();
    return max;
  } finally { chrome.kill('SIGKILL'); await sleep(500); rmSync(prof, { recursive: true, force: true }); }
}

console.log(`Triangle budget on ${Q}: cap ${CAP}${Q === 'low' ? `, target ${TRI_BUDGET.lowTarget}` : ''}`);
for (const id of ids) {
  // a hung page (heavily loaded machine, SwiftShader) must not stall the run: retry once, then fail the circuit
  const once = () => { const box = {}; return Promise.race([measure(id, box), sleep(+(process.env.BUDGET_TIMEOUT_MS || 480000)).then(() => { box.kill?.(); console.log(`  ${id}: timed out, retrying`); return 0; })]); };
  const t = (await once()) || (await once());
  check(t > 0 && t <= CAP, `${id}: ${t} triangles${Q === 'low' && t > TRI_BUDGET.lowTarget ? ' (over the 500k target)' : ''}`);
}
console.log(fails ? `${fails} FAILED` : 'all circuits within budget');
process.exit(fails ? 1 : 0);
