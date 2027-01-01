// Rewrites the circuit table, circuit count and circuit ids in README.md from src/circuits.js, so the README
// never drifts from the game. Run after adding or changing a circuit:  node tools/readme-circuits.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CIRCUITS } from '../src/circuits.js';
import { buildTrack } from '../src/track.js';

const README = join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md');
const TIME = { day: 'Day', sunset: 'Sunset', night: 'Night' };
const EARTH = CIRCUITS.filter((c) => c.group !== 'space'), SPACE = CIRCUITS.filter((c) => c.group === 'space');
const rows = EARTH.map((c) => {
  const km = (buildTrack(c.layout, c).L / 1000).toFixed(2);
  return `| ${c.name} | ${c.region} | ${km} km | ${TIME[c.timeOfDay] || c.timeOfDay[0].toUpperCase() + c.timeOfDay.slice(1)} | ${c.blurb} |`;
});
const table = ['| Circuit | Region | Lap | Default time | Character |', '|---|---|---|---|---|', ...rows].join('\n');
const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const n = CIRCUITS.length, word = words[n] || String(n);

const spaceRows = SPACE.map((c) => `| ${c.name} | ${c.region} | ${(buildTrack(c.layout, c).L / 1000).toFixed(2)} km | ${c.gravity ?? 1} g |`);
const spaceTable = ['| Circuit | World | Lap | Gravity |', '|---|---|---|---|', ...spaceRows].join('\n');
let md = readFileSync(README, 'utf8');
md = md.replace(/<!-- space:table -->[\s\S]*?<!-- \/space:table -->/, `<!-- space:table -->\n${spaceTable}\n<!-- /space:table -->`);
md = md.replace(/<!-- space:num -->[^<]*<!-- \/space:num -->/g, `<!-- space:num -->${SPACE.length}<!-- /space:num -->`);
md = md.replace(/<!-- earth:num -->[^<]*<!-- \/space:num -->/g, '');
md = md.replace(/<!-- earth:num -->[^<]*<!-- \/earth:num -->/g, `<!-- earth:num -->${EARTH.length}<!-- /earth:num -->`);
md = md.replace(/<!-- circuits:table -->[\s\S]*?<!-- \/circuits:table -->/, `<!-- circuits:table -->\n${table}\n<!-- /circuits:table -->`);
md = md.replace(/<!-- circuits:count -->[^<]*<!-- \/circuits:count -->/g, `<!-- circuits:count -->${word}<!-- /circuits:count -->`);
md = md.replace(/<!-- circuits:ids -->[\s\S]*?<!-- \/circuits:ids -->/g, `<!-- circuits:ids -->${CIRCUITS.map((c) => '`' + c.id + '`').join(', ')}<!-- /circuits:ids -->`);
md = md.replace(/<!-- circuits:num -->[^<]*<!-- \/circuits:num -->/g, `<!-- circuits:num -->${n}<!-- /circuits:num -->`);
writeFileSync(README, md);
console.log(`README: ${n} circuits (${EARTH.length} Earth, ${SPACE.length} space)`);
