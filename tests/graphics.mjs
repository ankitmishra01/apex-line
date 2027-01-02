// Headless checks for the graphics wiring (no browser).
//   canvas:   no linear colour written raw into a canvas texture (the verge band read dark green from above).
//   sky:      every pow(0.5 +/- 0.5 * x) in the sky shaders has x clamped (NaN specks above the sun).
// Run: node tests/graphics.mjs
import { readFileSync, readdirSync } from 'node:fs';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

{
  const bad = [];
  for (const f of readdirSync(new URL('../src/', import.meta.url))) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
    src.split('\n').forEach((l, k) => { if (/\b\w+\.(r|g|b) \* 255\b/.test(l) && !/SRGBColorSpace|getStyle|srgb/i.test(l)) bad.push(`${f}:${k + 1}`); });
  }
  const w = readFileSync(new URL('../src/world.js', import.meta.url), 'utf8');
  check(bad.length === 0 && /getRGB\(\{ r: 0, g: 0, b: 0 \}, THREE\.SRGBColorSpace\)/.test(w), `no linear colour written raw into a canvas (${bad.join(', ') || 'none'}); the verge reads its colour in sRGB`);
}

{
  // sky: pow() of a base that float error can push below zero is NaN on the GPU. Each `pow(0.5 +/- 0.5 * x, ...)`
  // in the sky shaders needs x clamped to [-1, 1] (QA #29: a dotted column of specks above the sun)
  const sky = readFileSync(new URL('../src/sky.js', import.meta.url), 'utf8');
  const vars = [...sky.matchAll(/pow\(0\.5 [-+] 0\.5 \* (\w+)/g)].map((m) => m[1]);
  const unclamped = [...new Set(vars)].filter((v) => !new RegExp(`float ${v} = clamp\\(`).test(sky));
  check(vars.length >= 3 && unclamped.length === 0, `sky: every pow(0.5 +/- 0.5 * x) has x clamped (${[...new Set(vars)].join(', ')}; unclamped: ${unclamped.join(', ') || 'none'})`);
}


console.log(fails ? `\n${fails} FAILED` : '\nall graphics checks passed');
process.exit(fails ? 1 : 0);
