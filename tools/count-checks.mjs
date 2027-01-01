// Runs every Node test suite in tests/ and prints how many checks each one passed, as a Markdown table for
// the README. Browser suites (browser.mjs, audio-browser.mjs) need Chrome and a server, so they are skipped.
//   node tools/count-checks.mjs
import { readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests');
const SKIP = new Set(['browser.mjs', 'audio-browser.mjs', 'webaudio-mock.mjs']);
const files = readdirSync(TESTS).filter((f) => f.endsWith('.mjs') && !SKIP.has(f)).sort();
const run = (f) => new Promise((res) => {
  const t0 = Date.now(); let out = '';
  const p = spawn(process.execPath, [join(TESTS, f)], { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => res({ f, code, pass: (out.match(/^PASS /gm) || []).length, fail: (out.match(/^FAIL /gm) || []).length, secs: (Date.now() - t0) / 1000 }));
});
// one at a time: some suites have timing checks that can fail when the machine is loaded
const results = [];
for (const f of files) results.push(await run(f));
let total = 0, bad = 0;
console.log('| Suite | Checks passed | Failed | Exit |\n|---|---|---|---|');
for (const r of results) {
  total += r.pass; if (r.fail || r.code) bad++;
  console.log(`| \`tests/${r.f}\` | ${r.pass} | ${r.fail} | ${r.code} |`);
}
console.log(`\n${results.length} suites, ${total} checks passed, ${bad} suites with failures`);
process.exit(bad ? 1 : 0);
