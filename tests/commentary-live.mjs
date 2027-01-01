// The booth as a live TV pair, on a scripted race (no physics, so every moment happens exactly when and
// where the script says). Callum Reade calls it, Marisol Vey gives her opinion after the big moments.
// Checks: every kind of moment the owner listed gets a line; passes and incidents name the corner;
// no line is said twice in a race; big news cuts off chatter; race news is said (and captioned) within
// about 1 s; stale chatter is dropped, not said late; there are silences; energy follows importance.
// Run: node tests/commentary-live.mjs [--print]
import { buildTrack } from '../src/track.js';
import { CIRCUITS } from '../src/circuits.js';
import { Commentary, CREW, BANKS, mapCorners, placeName } from '../src/commentary.js';

const PRINT = process.argv.includes('--print');
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

const circ = CIRCUITS.find((c) => c.id === 'lakeside-park');
const T = buildTrack(circ.layout, circ);
const L = T.L, V = 55, LAPS = 5;
const MAP = mapCorners(T);
const corner = (n) => MAP.corners.find((c) => c.num === n);

// ---- the two commentators ----
check(CREW.lead.name === 'Callum Reade' && CREW.colour.name === 'Marisol Vey', `the booth: ${CREW.lead.name} (${CREW.lead.role}) and ${CREW.colour.name} (${CREW.colour.role})`);

// ---- corner map from curvature ----
{
  const t4 = corner(4), t2 = corner(2);
  const inT4 = placeName(MAP, (t4.s0 + t4.s1) / 2, L), intoT2 = placeName(MAP, corner(6).s0 - 100, L);
  const back = placeName(MAP, (MAP.back.a + MAP.back.b) / 2, L), main = placeName(MAP, MAP.main.a + 250, L);
  check(t4.kind === 'hairpin' && inT4 === 'at the Turn 4 hairpin', `tight corner: "${inT4}" (Turn 4 turns ${(Math.abs(t4.ang) * 57.3).toFixed(0)} deg, radius ~${t4.radius} m)`);
  check(intoT2 === 'into Turn 6', `approach: "${intoT2}"`);
  check(back === 'down the back straight' && main === 'down the main straight', `straights: "${back}", "${main}"`);
  let all = 0;
  for (const c of CIRCUITS) {
    const Tc = buildTrack(c.layout, c), m = mapCorners(Tc);
    const names = new Set(); for (let s = 0; s < Tc.L; s += 20) names.add(placeName(m, s, Tc.L));
    if (m.corners.length >= 4 && [...names].some((n) => /^(into|in|at the) .*Turn \d+/.test(n)) && [...names].some((n) => /straight/.test(n))) all++;
  }
  check(all === CIRCUITS.length, `every circuit gets Turn numbers and straights from its curvature (${all}/${CIRCUITS.length})`);
}

// ---- big pools ----
{
  const need = ['lights', 'start_hold', 'start_steal', 'pass', 'lead_change', 'player_pass', 'player_passed', 'player_lead', 'battle', 'battle_lead',
    'fastest_lap', 'fastest_lap_you', 'you_pb', 'spin', 'spin_you', 'contact', 'contact_you', 'wing', 'crash_bike', 'crash_bike_you', 'hit_seeker',
    'hit_cannon', 'hit_by_you', 'hit_on_you', 'shield', 'shield_you', 'rain', 'final_lap', 'photo', 'winner', 'winner_you', 'c_lead_change', 'c_spin'];
  const small = need.filter((b) => (BANKS[b]?.length || 0) < 7);
  check(!small.length, `every main moment has a big pool of lines (smallest: ${Math.min(...need.map((b) => BANKS[b].length))}; pass ${BANKS.pass.length}, lead change ${BANKS.lead_change.length})${small.length ? ' small: ' + small.join(' ') : ''}`);
  const colourOnlyReplies = Object.keys(BANKS).filter((b) => b.startsWith('c_'));
  check(colourOnlyReplies.length > 10 && !('c_idle' in BANKS) && !('q_chat' in BANKS), `Marisol has no idle chat of her own (${colourOnlyReplies.length} reply banks)`);
}

// ---- a scripted race ----
const NAMES = ['R. Okafor', 'E. Lindqvist', 'L. Moreau', 'You', 'K. Mensah', 'S. Tanaka', 'Y. Haddad'];
const LIV = [0x0fb5a6, 0x4fb3e8, 0x1d3f9a, 0xff6a13, 0xa8642a, 0xd6336c, 0xc1121f];

function idxAt(s) { let lo = 0, hi = T.n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (T.s[m] <= s) lo = m; else hi = m - 1; } return lo; }

function runRace(seed) {
  const cars = NAMES.map((name, k) => ({
    name, player: name === 'You', kind: k === 6 ? 'bike' : 'car', livery: { main: LIV[k] }, base: -10 - k * 80, off: 0,
    s: 0, laps: -1, v: V, h: 0, idx: 0, x: 0, z: 0, lastLap: NaN, lapStart: 0, finished: false, wingDamage: 0, damage: 0, fallen: 0, impact: null,
  }));
  const [OK, LI, MO, YOU, ME, TA, HA] = cars;
  const weather = { rain: 0, wet: 0, overcast: 0.3, lineDry: 0, precip: 'rain' };
  const com = new Commentary({ seed });
  const moves = [];          // { car, t0, dur, delta }
  const events = [];         // what happened, when (race time), and which lines count as calling it
  const pending = [];        // passes: timed when the mover actually gets ahead
  let t = 0;
  const prog = (c) => c.base + V * t + c.off;
  const move = (car, delta, dur = 0.3) => moves.push({ car, t0: t, dur, delta, done: 0 });
  const mark = (type, re, extra = {}) => events.push({ type, re, t, ...extra });
  // a pass: the mover takes the slot just ahead of the car it passes, which drops back a little
  const pass = (type, re, a, b, d = 25, extra = {}) => { if (!a || !b) return; move(a, prog(b) - prog(a) + d); move(b, -d); pending.push({ type, re, a, b, extra }); };
  const order = () => [...cars].filter((c) => !c.finished).sort((x, y) => prog(y) - prog(x));
  const ahead = (c) => { const o = order(); return o[o.indexOf(c) - 1]; };
  const LEAD = /^(lead_change|lead_back|player_lead|player_lost_lead)$/;
  const when = (c, lap, s) => c.laps === lap && c.s >= s;
  const finishOrder = [];
  const progress = (c) => (c.finished ? 1e9 - finishOrder.indexOf(c) : c.laps * L + c.s);
  let preempt = null, finishT = 0;
  com.onLine = (line) => {   // big news while Callum is mid-chatter: P2 takes the lead 0.2 s into a quiet-time line
    if (!preempt && line.pri <= 3 && !line.reply && t > 175 && t < 230 && !cars.some((c) => c.finished)) preempt = { at: t + 0.2, chatter: line };
  };
  const script = [
    { when: () => when(MO, 0, corner(2).s0 - 60), go: () => pass('pass', /^pass/, MO, LI, 25, { corner: true }) },
    { when: () => when(YOU, 0, corner(4).s0 - 30), go: () => pass('player pass', /^player_pass/, YOU, ahead(YOU), 25, { corner: true }) },
    // a close battle: the car behind you sits 14 m back (0.25 s) for 12 s; the call comes once it has lasted 6 s
    { when: () => t >= 26, go: () => { const o = order(), b = o[o.indexOf(YOU) + 1]; YOU.rival = b; move(b, prog(YOU) - prog(b) - 14, 1.5); mark('close battle', /^battle/); events[events.length - 1].t += 7.5; events[events.length - 1].slack = 3; } },
    { when: () => t >= 38, go: () => move(YOU.rival, -36, 2) },
    { when: () => when(TA, 0, 1900), go: () => { TA.spinT = t; mark('spin', /^spin/, { corner: true }); move(TA, -60, 1.5); } },
    { when: () => t >= 45, go: () => { weather.overcast = 0.7; } },
    { when: () => t >= 52, go: () => { weather.rain = 0.5; mark('rain arriving', /^rain$/); } },
    { when: () => t >= 70, go: () => { com.event({ type: 'hit', by: YOU, target: LI, item: 'seeker' }); mark('arcade hit', /^hit_/); } },
    { when: () => t >= 79, go: () => { com.event({ type: 'blocked', by: LI, target: YOU, item: 'cannon' }); mark('shield save', /^shield/); } },
    { when: () => t >= 88, go: () => { HA.impact = { kind: 'car', strength: 0.8, vn: 12 }; mark('contact', /^contact/, { corner: true }); } },
    { when: () => t >= 97, go: () => { LI.wingDamage = 1; mark('lost front wing', /^wing/); } },
    { when: () => t >= 106, go: () => { HA.fallenT = t; mark('rider thrown off', /^crash_bike/, { corner: true }); move(HA, -70, 2.5); } },
    { when: () => order()[1].laps === 1 && order()[1].s >= corner(8).s0 - 40, go: () => { const o = order(); pass('lead change', LEAD, o[1], o[0], 35, { corner: true }); } },
    { when: () => t >= 140, go: () => { weather.rain = 0; mark('rain stopping', /^clearing$/); } },
    { when: () => when(YOU, 2, corner(4).s0 - 30), go: () => pass('player pass 2', /^player_(pass|lead)/, YOU, ahead(YOU), 25, { corner: true }) },
    { when: () => t >= 155, go: () => { weather.lineDry = 0.7; mark('dry line', /^dry_line$/); } },
    { when: () => t >= 172, go: () => { weather.wet = 0.03; mark('track dry', /^dry$/); } },
    { when: () => when(ME, 3, 600), go: () => { com.event({ type: 'hit', by: ME, target: cars.reduce((a, b) => (prog(a) > prog(b) ? a : b)), item: 'cannon' }); mark('hit on the leader', /^hit_/); } },
    // a collision of moments: the leader loses a wing just as two backmarkers swap; the backmarker pass is chatter
    { when: () => t >= 232, go: () => { const lead = cars.reduce((a, b) => (prog(a) > prog(b) ? a : b)); lead.wingDamage = 1; mark('leader wing', /^wing/); pass('backmarker pass', /^pass/, TA, HA, 30, { optional: true }); } },
    // the final lap: second place closes right up for a photo finish
    { when: () => cars.some((c) => c.laps === LAPS - 1 && c.s > L - 900), go: () => { const [a, b] = [...cars].sort((x, y) => prog(y) - prog(x)); move(b, prog(a) - prog(b) - 3, 6); } },
  ];
  const fired = new Set();
  const dt = 1 / 120;
  com.reset({ cars, T, circuit: circ, totalLaps: LAPS, weather, arcade: true });
  for (let k = 0; k < 5 * 120; k++) com.update(dt, { state: 'countdown', progress });
  mark('lights', /^lights$/); mark('getaway', /^start_(hold|steal)/); events[1].t = 5.5;
  while (t < 400 && !cars.every((c) => c.finished)) {
    t += dt;
    for (let k = 0; k < script.length; k++) if (!fired.has(k) && script[k].when()) { fired.add(k); script[k].go(); }
    if (preempt && !preempt.done && t >= preempt.at) {
      preempt.done = true;
      const [a, b] = order();
      preempt.t = t; pass('big news over chatter', LEAD, b, a, 25);
      preempt.ev = pending[pending.length - 1];
    }
    for (const m of moves) { const f = Math.min(1, (t - m.t0) / m.dur); m.car.off += (f - m.done) * m.delta; m.done = f; }
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i];
      if (prog(p.a) > prog(p.b)) { pending.splice(i--, 1); events.push({ type: p.type, re: p.re, t, ...p.extra }); if (preempt?.ev === p) preempt.passT = t; }
    }
    if (weather.rain > 0 && weather.wet < 0.7) weather.wet = Math.min(0.7, weather.wet + dt * 0.08);
    weather.rain === 0 && weather.wet > 0.1 && t > 140 && t < 172 && (weather.wet = Math.max(0.1, weather.wet - dt * 0.01));
    for (const c of cars) {
      const p = prog(c);
      const laps = Math.floor(p / L);
      if (laps > c.laps) {
        if (c.laps >= 0) c.lastLap = t - c.lapStart;
        c.lapStart = t; c.laps = laps;
        if (laps >= LAPS && !c.finished) { c.finished = true; finishOrder.push(c); if (finishOrder.length === 1) finishT = t; }
      }
      c.s = ((p % L) + L) % L; c.idx = idxAt(c.s); c.x = T.px[c.idx]; c.z = T.pz[c.idx];
      c.h = T.ang[c.idx] + (c.spinT != null && t - c.spinT < 1.2 ? Math.PI : 0);
      c.fallen = c.fallenT != null && t - c.fallenT < 2.5 ? 1 : 0;
    }
    com.update(dt, { state: 'race', raceT: t, progress, finishOrder });
    for (const c of cars) c.impact = null;
  }
  const winT = t;
  // the finish
  const [w, second] = finishOrder;
  events.push({ type: 'photo finish', re: /^photo/, t: finishT });
  events.push({ type: 'winner', re: /^(winner|photo)/, t: finishT });
  events.push({ type: 'fastest lap', re: /^fastest_lap/, t: 0, any: true });
  events.push({ type: 'personal best', re: /^(you_pb|you_pb_plain|fastest_lap_you)$/, t: 0, any: true });
  events.push({ type: 'your progress', re: /^(idle_you|lap1_player|start_player|battle_you)/, t: 0, any: true });
  events.push({ type: 'final lap', re: /^final_lap(_close|_you_lead)?$/, t: 0, any: true });
  events.push({ type: 'podium', re: /^podium/, t: 0, any: true });
  events.push({ type: 'result against the grid', re: /^you_result/, t: 0, any: true });
  void w; void second;
  for (let k = 0; k < 120 * 15; k++) { t += dt; com.update(dt, { state: 'done', raceT: t, progress, finishOrder }); }
  return { com, log: com.log, events, preempt, finishOrder, winT, second };
}

const SEEDS = [1, 2, 3, 4, 5, 6];
let sample = null;
const misses = new Map();
for (const seed of SEEDS) {
  const r = runRace(seed);
  const { log, events } = r;
  if (seed === 1) sample = r;
  const tag = `seed ${seed}`;
  // every listed moment gets a line, and the live ones within about 1 s
  const lateOnes = [];
  for (const e of events) {
    const l = log.find((x) => e.re.test(x.bank) && (e.any || x.t >= e.t - 0.06));
    if (!l) { if (!e.optional) misses.set(e.type, (misses.get(e.type) || 0) + 1); continue; }
    e.line = l;
    if (!e.any && !e.optional && l.t - e.t > (e.slack ?? 1.1)) lateOnes.push(`${e.type} ${(l.t - e.t).toFixed(2)} s`);
  }
  check(!events.some((e) => !e.optional && !e.line), `${tag}: every listed moment is called (${events.filter((e) => e.line).length} of ${events.length})${events.filter((e) => !e.optional && !e.line).map((e) => ' MISSING ' + e.type).join('')}`);
  check(!lateOnes.length, `${tag}: each moment is called within ~1 s of happening${lateOnes.length ? ': ' + lateOnes.join(', ') : ''}`);
  const live = log.filter((l) => l.live);
  const worst = Math.max(...live.map((l) => l.late));
  check(worst <= 1.05, `${tag}: all ${live.length} live calls are said and captioned at most ${worst.toFixed(2)} s after the moment`);
  // corners named
  const cornerLines = events.filter((e) => e.corner && e.line).map((e) => e.line);
  const unnamed = cornerLines.filter((l) => !/Turn \d+|straight|hairpin/.test(l.text));
  check(cornerLines.length >= 5 && !unnamed.length, `${tag}: passes and incidents name the place (${cornerLines.length - unnamed.length}/${cornerLines.length})${unnamed.map((l) => ' UNNAMED "' + l.text + '"').join('')}`);
  // no line twice
  const texts = log.map((l) => l.text), dup = texts.filter((x, k) => texts.indexOf(x) !== k);
  check(!dup.length, `${tag}: no line is said twice (${log.length} lines)${dup.length ? ': ' + dup[0] : ''}`);
  // big news pre-empts chatter
  const pe = r.preempt;
  const peLine = pe?.passT != null && log.find((l) => /^(lead_change|lead_back|player_lead|player_lost_lead)$/.test(l.bank) && l.t >= pe.passT - 0.06);
  const chat = pe && log.find((l) => l.talkT === pe.chatter.talkT);
  check(!!peLine && peLine.cut && peLine.t - pe.passT <= 1.1 && peLine.talkT < chat.talkT + chat.dur,
    `${tag}: a lead change cuts off chatter ("${pe?.chatter.text.slice(0, 40)}..." cut ${peLine ? (peLine.talkT - chat.talkT).toFixed(2) : '?'} s in, ${peLine ? (peLine.t - pe.passT).toFixed(2) : '?'} s after the pass)`);
  const bigLate = log.filter((l) => l.live && l.pri >= 8).map((l) => l.late);
  check(bigLate.length >= 4 && Math.max(...bigLate) <= 1.05, `${tag}: big news (${bigLate.length} calls) never waits more than ${Math.max(...bigLate).toFixed(2)} s`);
  // stale chatter is dropped, not said late
  const stale = r.com.dropped.filter((d) => d.why === 'stale');
  const bp = events.find((e) => e.type === 'backmarker pass');
  check(stale.length > 0 && (!bp?.line || bp.line.t - bp.t <= 1.1), `${tag}: stale lines are dropped (${stale.length}: ${[...new Set(stale.map((d) => d.bank))].slice(0, 6).join(' ')}), never said late`);
  // silence
  let silent = 0, longest = 0, pauses = 0;
  const race = log.filter((l) => l.t > 0 && l.t < r.winT);
  for (let k = 1; k < race.length; k++) {
    const g = race[k].talkT - (race[k - 1].talkT + race[k - 1].dur);
    if (g > 0) silent += g;
    longest = Math.max(longest, g); if (g >= 3) pauses++;
  }
  check(longest >= 8 && pauses >= 6 && silent / r.winT > 0.3, `${tag}: there are silences (${(100 * silent / r.winT).toFixed(0)}% of the race quiet, ${pauses} pauses of 3 s+, longest ${longest.toFixed(1)} s)`);
  // Marisol: a beat after Callum, only after the big moments, and not every time
  const vey = log.map((l, k) => [l, log[k - 1]]).filter(([l]) => l.speaker === 'colour');
  const bigCalls = log.filter((l) => l.speaker === 'lead' && !l.reply && l.pri >= 6).length;
  check(vey.length >= 2 && vey.every(([l, p]) => l.reply && p.speaker === 'lead' && p.pri >= 6 && l.talkT - (p.talkT + p.dur) >= 0.3) && vey.length < bigCalls,
    `${tag}: Marisol reacts a beat after ${vey.length} of Callum's ${bigCalls} big calls, never to chatter`);
  // energy follows importance
  const heat = (ls) => ls.reduce((a, l) => a + l.heat, 0) / Math.max(1, ls.length);
  const hot = log.filter((l) => !l.reply && l.pri >= 8 && l.live), calm = log.filter((l) => !l.reply && l.pri <= 3);
  check(hot.length && calm.length && heat(hot) >= heat(calm) + 1, `${tag}: energy scales with importance (big news heat ${heat(hot).toFixed(1)}, chatter ${heat(calm).toFixed(1)})`);
  check(log.every((l) => !/\{\w+\}|undefined|NaN|\byou (has|is|was|goes|takes)\b/i.test(l.text)), `${tag}: every line renders cleanly`);
}
check(misses.size === 0, `no moment was missed in any of ${SEEDS.length} races${[...misses].map(([k, v]) => ` ${k} x${v}`).join('')}`);

console.log('\n-- sample: seed 1, Lakeside Park, 5 laps --');
const show = PRINT ? sample.log : sample.log.filter((l) => l.t > 0);
for (const l of show) console.log(`  [${l.t.toFixed(1).padStart(6)} s, said ${l.late.toFixed(2)} s after] ${l.name}${l.cut ? ' (cuts in)' : ''}: ${l.text}`);
if (fails) { console.log(`\n${fails} check(s) failed`); process.exit(1); }
console.log('\nall commentary-live checks passed');
