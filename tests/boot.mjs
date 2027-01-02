// Boot robustness (no browser): bad graphics settings and denied storage must never stop the game loading.
//   quality: any unknown ?quality= or saved value falls back to Auto and detail() always returns a tier;
//   storage: every localStorage read/write in src/ is guarded (try/catch or the safe `store` in main.js);
//   boot screen: a load error offers "Reset settings and reload" that clears only the game's settings keys.
// Run: node tests/boot.mjs
import { readFileSync, readdirSync } from 'node:fs';
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

const { setQuality, quality, detail, LEVELS } = await import('../src/quality.js');
for (const bad of ['ultra', 'HIGHEST', '', null, undefined, '0', '{}', 'low ']) {
  setQuality(bad);
  check(quality().setting === 'auto' && detail() && typeof detail().pixelRatio === 'number', `setQuality(${JSON.stringify(bad)}) falls back to Auto with a working tier (${quality().level})`);
}
for (const ok of [...LEVELS, 'auto', 'High']) {
  setQuality(ok);
  check(detail() && (ok.toLowerCase() === 'auto' || quality().level === ok.toLowerCase()), `setQuality('${ok}') is honoured (${quality().level})`);
}

// storage: no unguarded localStorage call anywhere in src/ (a throw on a storage-denied browser kills the boot)
const dir = new URL('../src/', import.meta.url);
let bare = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
  readFileSync(new URL(f, dir), 'utf8').split('\n').forEach((line, i) => {
    if (/localStorage\.(getItem|setItem|removeItem)/.test(line) && !/try\s*\{/.test(line) && !/^\s*\/\//.test(line)) bare.push(`${f}:${i + 1}`);
  });
}
check(bare.length === 0, `every localStorage read/write is guarded${bare.length ? ': ' + bare.join(', ') : ''}`);
const main = readFileSync(new URL('main.js', dir), 'utf8');
check(/const store = \(\(\) => \{[\s\S]{0,400}catch \{ ls = null; \}/.test(main), 'main.js has a safe store with a memory fallback');

// boot screen reset button
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
check(/boot-reset/.test(html) && /apex-line-\(quality\|circuit\|assist\|setup\|coached\|commentary\)/.test(html) && !/best-lap/.test(html.match(/apex-line-\(([^)]*)\)/)?.[1] || ''),
  'the boot error offers a settings reset that keeps lap records');

console.log(fails ? `\n${fails} FAILED` : '\nall boot checks passed');
process.exit(fails ? 1 : 0);
