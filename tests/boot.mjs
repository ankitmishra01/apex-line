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

// Auto: steps down under load, back up after ~10 s of steady 60 fps, never back to a level that failed
{
  const { autoTick, autoReset, UP_WINDOWS } = await import('../src/quality.js');
  const run = (ms, secs) => { let ch = 0; for (let t = 0; t < secs * 1000; t += ms) if (autoTick(ms)) ch++; return ch; };
  autoReset(); setQuality('auto'); quality().level = 'medium';
  run(16.7, 2 * UP_WINDOWS + 1);
  check(quality().level === 'high', `Auto steps up from Medium to High after ${UP_WINDOWS} steady windows (${quality().level})`);
  run(30, 4.1);
  check(quality().level === 'medium', `Auto steps down when High runs at 30 fps (${quality().level})`);
  run(16.7, 60);
  check(quality().level === 'medium', 'Auto never goes back to a level that failed this session');
  autoReset(); setQuality('auto'); quality().level = 'medium';
  autoTick(900); run(16.7, 1.9); run(40, 0.15);
  check(quality().level === 'medium', 'a single load hitch does not count as a slow window');
  setQuality('medium'); run(40, 6);
  check(quality().level === 'medium', 'a fixed setting never changes on its own');
  autoReset();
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

// URL options only pick values the menus offer; ?ts is capped at 8
{
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  check(/offer\(el\.timeSel, params\.get\('time'\)\)/.test(main) && /offer\(el\.modeSel/.test(main) && /offer\(el\.weatherSel/.test(main) && /offer\(el\.vehicleSel/.test(main)
    && !/\.value = params\.get\('(time|mode|weather)'\)/.test(main), 'URL options ?time ?mode ?vehicle ?weather are checked against the menu options');
  check(/TIME_SCALE = Math\.min\(8,/.test(main), '?ts is capped at 8');
}

// share card and tab: absolute og/twitter image that exists in the repo, an inline favicon (no 404), a title that
// covers every vehicle class
{
  const og = html.match(/property="og:image" content="([^"]+)"/)?.[1] || '';
  const tw = html.match(/name="twitter:image" content="([^"]+)"/)?.[1] || '';
  const file = og.replace('https://ankitmishra01.github.io/apex-line/', '../');
  let exists = false; try { readFileSync(new URL(file, import.meta.url)); exists = true; } catch {}
  check(/^https:\/\//.test(og) && og === tw && exists, `og:image / twitter:image are absolute and the file exists (${og})`);
  check(/name="twitter:card" content="summary_large_image"/.test(html) && /property="og:title"/.test(html) && /property="og:description"/.test(html), 'og title/description and a large twitter card');
  check(/<link rel="icon"[^>]+href="data:image\/svg\+xml/.test(html), 'an inline favicon, so no 404 on every load');
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1] || '';
  check(/bikes/.test(title) && /trucks/.test(title) && !/open-wheel/.test(title), `the tab title covers the whole game (${title})`);
}

// MOBILE: the portrait card (#rotate) must not sit inside anything the portrait-race rule hides (visibility
// inherits: hiding #hud once hid the card too, and the player saw a bare pause menu)
{
  const rule = html.match(/body\.touch\.racing[^{]*\{ visibility: hidden; \}/g) || [];
  const hidden = rule.flatMap((r) => [...r.matchAll(/body\.touch\.racing (#[\w-]+)(?![\w-]| >)/g)].map((m) => m[1]));
  check(rule.length > 0 && hidden.length >= 2 && !hidden.includes('#rotate') && /body\.touch\.racing #rotate \{[^}]*display: grid/.test(html),
    `portrait race: a full-screen rotate card over the hidden panels (${hidden.join(', ')})`);
  check(!hidden.includes('#hud'), 'portrait race: #hud itself is not hidden (the rotate card lives inside it)');
}

console.log(fails ? `\n${fails} FAILED` : '\nall boot checks passed');
process.exit(fails ? 1 : 0);
