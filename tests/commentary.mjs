// Headless checks for the race commentary (src/commentary.js): runs full AI races the way
// main.js does (grid, laps, Arcade items, changeable weather with rain forced early) and checks
// the booth calls the start, an overtake, a lead change, the rain, the final lap and the finish,
// never repeats a line and keeps to its rate limit. Run: node tests/commentary.mjs [--print]
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import * as PH from '../src/physics.js';
import { aiInput, autoRecover } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { Arcade, aiItemDecision, aiShootDecision, aiHazardOffset } from '../src/items.js';
import { createWeather } from '../src/weather.js';
import { Commentary, CREW, mapCorners, placeName, bus } from '../src/commentary.js';

const { makeCar, stepCar, collideCars, spinOut, hop } = PH;
const PRINT = process.argv.includes('--print');
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// Same names and liveries as DRIVERS in main.js (the booth reads c.name / c.livery off the cars): the full 12-car field.
const DRIVERS = [
  { name: 'R. Okafor', livery: { main: 0x0fb5a6 }, skill: 0.965 },
  { name: 'E. Lindqvist', livery: { main: 0x4fb3e8 }, skill: 0.958 },
  { name: 'L. Moreau', livery: { main: 0x1d3f9a }, skill: 0.95 },
  { name: 'K. Mensah', livery: { main: 0xa8642a }, skill: 0.943 },
  { name: 'S. Tanaka', livery: { main: 0xd6336c }, skill: 0.935 },
  { name: 'Y. Haddad', livery: { main: 0xc1121f }, skill: 0.928 },
  { name: 'M. Ferreira', livery: { main: 0x8bc926 }, skill: 0.92 },
  { name: 'P. Raghavan', livery: { main: 0xf2c800 }, skill: 0.913 },
  { name: 'A. Novak', livery: { main: 0x6b3fd1 }, skill: 0.905 },
  { name: 'I. Valdivia', livery: { main: 0xf0f0f0 }, skill: 0.898 },
  { name: 'H. Seo', livery: { main: 0x2a2d34 }, skill: 0.89 },
  { name: 'You', livery: { main: 0xff6a13 }, player: true },
];
const noop = () => {};
const stubFx = { impact: noop, parts: noop, sparks: { emit: noop }, smoke: { emit: noop } };

function race({ circuitId, laps = 3, arcadeOn = true, rainSoon = true, seed = 7, kind = 'car', grid = DRIVERS, weatherMode = 'changeable' }) {
  const circ = CIRCUITS.find((c) => c.id === circuitId) || CIRCUITS[0];
  const T = buildTrack(circ.layout, circ);
  const cars = grid.map((d, k) => {
    const i = (T.n - Math.round((10 + k * 8) / T.ds)) % T.n;
    const c = makeCar(T, i, k % 2 ? 3.5 : -3.5, kind);
    Object.assign(c, { drv: { skill: (d.skill || 0.93) * 0.96, lane: (k % 3 - 1) * 0.6 }, name: d.name, player: !!d.player, livery: d.livery,
      laps: -1, check: true, prevS: c.s, lapStart: 0, lastLap: NaN, best: Infinity, finished: false, finishTime: 0 });
    return c;
  });
  const weather = createWeather({ mode: weatherMode, seed, raceSecs: laps * T.L / 50, chance: rainSoon ? 1 : 0 });
  if (rainSoon && weather.plan) { weather.plan.start = 30; weather.plan.end = 30 + 70; }
  const finishOrder = [];
  const progress = (c) => (c.finished ? 1e9 - finishOrder.indexOf(c) : c.laps * T.L + c.s);
  const com = new Commentary({ seed });
  let A = null;
  if (arcadeOn) {
    A = new Arcade(new THREE.Scene(), T, { spinOut, hop, effects: stubFx, onEvent: (e) => com.event(e) });
    A.reset(cars);
  }
  com.reset({ cars, T, circuit: circ, totalLaps: laps, weather, arcade: arcadeOn });
  const dt = 1 / 120;
  // countdown: the booth may only say its intro
  for (let t = 0; t < 6; t += dt) com.update(dt, { state: 'countdown', progress });
  const countdownLines = com.log.length;
  let raceT = 0, leader = null, leadChanges = 0, heldT = 0;
  while (raceT < 900 && !cars.every((c) => c.finished)) {
    raceT += dt;
    weather.update(dt, true); T.wet = weather.wet; T.lineDry = weather.lineDry;
    for (const c of cars) {
      const lane = c.drv.lane + (A ? aiHazardOffset(c, T, A, c.drv.lane) : 0);
      stepCar(c, aiInput(c, T, { skill: c.finished ? c.drv.skill * 0.75 : c.drv.skill, lane }, cars), dt, T);
      autoRecover(c, T, dt);
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) {
        c.laps++; c.check = false;
        if (c.laps >= 1) { c.lastLap = raceT - c.lapStart; c.best = Math.min(c.best, c.lastLap); }
        c.lapStart = raceT;
        if (c.laps >= laps && !c.finished) { c.finished = true; c.finishTime = raceT; finishOrder.push(c); }
      }
      c.prevS = c.s;
    }
    collideCars(cars, dt);
    if (A) {
      A.update(dt, cars, raceT);
      for (const c of cars) if (!c.finished && aiItemDecision(c, cars, T, A)) A.use(c);
      for (const c of cars) if (!c.finished && aiShootDecision(c, cars, A)) A.shoot(c);
    }
    com.update(dt, { state: 'race', raceT, progress, finishOrder });
    if (raceT > 3) {   // real lead changes on track that last 2 s or more, to compare with what the booth calls
      let top = cars[0]; for (const c of cars) if (progress(c) > progress(top)) top = c;
      if (!leader) leader = top;
      if (top === leader) heldT = 0;
      else if ((heldT += dt) >= 2) { leadChanges++; leader = top; heldT = 0; }
    }
    for (const c of cars) c.impact = null;      // main.js consumes impacts after the booth has seen them
  }
  // let the booth finish its sentence
  for (let k = 0; k < 120 * 15; k++) com.update(dt, { state: 'done', raceT, progress, finishOrder });
  A?.dispose();
  return { com, log: com.log, countdownLines, cars, finishOrder, circ, T, leadChanges };
}

function checks(label, r, want) {
  const { log } = r;
  const banks = new Set(log.map((l) => l.bank));
  const has = (...b) => b.some((x) => banks.has(x));
  if (PRINT) { for (const l of log) console.log(`   [${l.t.toFixed(1).padStart(6)}s L${l.lap}] ${l.name}: ${l.text}`); console.log("   dropped:", r.com.dropped.map((d) => `${d.bank}@${d.t.toFixed(0)}(${d.why})`).join(" ")); }
  console.log(`  ${label}: ${log.length} lines; banks: ${[...banks].join(' ')}`);
  check(r.countdownLines <= 1 && (!log[0] || /intro/.test(log[0].bank)), `${label}: only the intro before the lights (${r.countdownLines})`);
  check(has('lights'), `${label}: lights out is called`);
  // REALTIME: race news is spoken (and captioned) within about 1 s of the moment it happened;
  // status summaries (your start, your last lap, the podium, your result) wait for the first gap
  const news = log.filter((l) => l.live);
  const worst = news.reduce((m, l) => Math.max(m, l.late ?? 0), 0);
  check(news.length > 10 && worst <= 1.05, `${label}: race news is live, said at most ${worst.toFixed(2)} s after it happened (${news.length} calls)`);
  const status = log.filter((l) => !l.live && !l.reply && !/^intro/.test(l.bank));
  const worstS = status.filter((l) => !/^(podium|you_result)/.test(l.bank)).reduce((m, l) => Math.max(m, l.late ?? 0), 0);
  const worstF = status.filter((l) => /^(podium|you_result)/.test(l.bank)).reduce((m, l) => Math.max(m, l.late ?? 0), 0);
  check(worstS <= 6 && worstF <= 12, `${label}: status summaries wait at most ${worstS.toFixed(2)} s for a gap, the podium and your result ${worstF.toFixed(2)} s (${status.length})`);
  check(has('start_hold', 'start_steal', 'start_player_up', 'start_player_down', 'start_player_same'), `${label}: the getaway is called`);
  if (want.pass) check(has('pass', 'pass_again', 'pass_trouble', 'player_pass', 'player_pass_multi', 'player_passed'), `${label}: an overtake is called`);
  if (want.lead) check(has('lead_change', 'player_lead', 'player_lost_lead', 'start_steal'), `${label}: a lead change is called`);
  if (want.rain) check(has('rain'), `${label}: rain arriving is called`);
  if (want.final) check(has('final_lap', 'final_lap_close', 'final_lap_you', 'final_lap_you_lead'), `${label}: the final lap is called`);
  check(has('winner', 'winner_you', 'photo', 'photo_you'), `${label}: the winner is called`);
  if (want.podium) check([...banks].some((b) => b.startsWith('podium')), `${label}: the podium is called`);
  check(has('you_result_up', 'you_result_down', 'you_result_same', 'winner_you', 'photo_you'), `${label}: the player's result vs grid is called`);
  const texts = log.map((l) => l.text);
  const dup = texts.filter((t, k) => texts.indexOf(t) !== k);
  check(dup.length === 0, `${label}: no line repeats${dup.length ? ': ' + dup[0] : ''}`);
  // rate limit: news may cut in once a line has had 0.6 s to land; at most 10 lines in any 20 s
  let minGap = Infinity, maxWin = 0;
  for (let k = 1; k < log.length; k++) minGap = Math.min(minGap, log[k].talkT - log[k - 1].talkT);
  for (let k = 0; k < log.length; k++) maxWin = Math.max(maxWin, log.filter((l) => l.talkT >= log[k].talkT && l.talkT < log[k].talkT + 20).length);
  // after the winner: only the finish, the podium, the results, your lines and the top three (QA #12). Each
  // logged line says whether it was about the midfield (mid); none of those may be spoken once the winner is home
  const wIdx = log.findIndex((l) => /^(winner|photo)/.test(l.bank));
  const after = wIdx < 0 ? [] : log.slice(wIdx + 1).filter((l) => l.mid);
  check(log.some((l) => l.mid) && after.length === 0, `${label}: after the winner the booth stays on the finish (${after.length} midfield lines${after.length ? ': ' + after.map((l) => l.bank).join(', ') : ''})`);
  check(minGap >= 0.6 && maxWin <= 10, `${label}: rate limit holds (closest gap ${minGap.toFixed(2)} s, busiest 20 s: ${maxWin} lines)`);
  check(log.every((l) => l.speaker === 'lead' || l.speaker === 'colour') && log.some((l) => l.speaker === 'colour'), `${label}: both voices speak (${log.filter((l) => l.speaker === 'colour').length} analyst lines)`);
  const replies = log.map((l, k) => [l, log[k - 1]]).filter(([l]) => l.speaker === 'colour');
  check(replies.every(([l, p]) => l.reply && p && p.speaker === 'lead' && p.pri >= 6 && l.talkT - p.talkT < 8), `${label}: Marisol only answers Callum's big calls, straight after them (${replies.length})`);
  check(log.every((l) => !/\{\w+\}|undefined|NaN|\byou (has|is|was|goes|takes)\b/i.test(l.text)), `${label}: every line renders cleanly`);
  return banks;
}

// ---- corner naming works on every circuit ----
for (const c of CIRCUITS) {
  const T = buildTrack(c.layout, c);
  const m = mapCorners(T);
  const names = new Set();
  for (let s = 0; s < T.L; s += 25) names.add(placeName(m, s, T.L));
  check(m.corners.length >= 4 && m.main && [...names].every((n) => typeof n === 'string' && n.length > 4), `${c.id}: ${m.corners.length} corners named, main straight found${m.back ? ', back straight too' : ''}`);
}
check(CREW.lead.name !== CREW.colour.name, `two commentators: ${CREW.lead.name} (lead) and ${CREW.colour.name} (analyst)`);

// ---- races ----
const heard = [];
bus.on('line', (l) => heard.push(l));
console.log('\n== Arcade, Lakeside Park, 3 laps, rain forced early');
const r1 = race({ circuitId: 'lakeside-park', laps: 3, arcadeOn: true, rainSoon: true, seed: 11 });
const b1 = checks('arcade lakeside', r1, { pass: true, rain: true, final: true, podium: true });
check(heard.length >= r1.log.length, `event bus carries every line (${heard.length})`);
check([...b1].some((b) => /^hit_|shield/.test(b)), 'arcade hits are called');

console.log('\n== Grand Prix, Marina Quay, 2 laps');
const r2 = race({ circuitId: 'marina-quay', laps: 2, arcadeOn: false, rainSoon: true, seed: 5 });
checks('gp marina', r2, { pass: true, rain: true, final: true, podium: true });

console.log('\n== Arcade on bikes, Dune Lights, 2 laps, 12-bike grid');
const BIG = DRIVERS;   // the game's own 12-car field
const r3 = race({ circuitId: 'dune-lights', laps: 2, arcadeOn: true, rainSoon: false, seed: 3, kind: 'bike', grid: BIG });
checks('bikes dune 12', r3, { pass: true, final: true, podium: true });
const carWords = r3.log.filter((l) => /\bcars?\b/i.test(l.text));
check(carWords.length === 0, `bikes: no line calls a bike a car${carWords.length ? ': ' + carWords[0].text : ''}`);

// a race that starts in the rain: the rain is the setting, not news (QA #10)
console.log('\n== Grand Prix, Lakeside Park, 1 lap, wet from the start');
const r4 = race({ circuitId: 'lakeside-park', laps: 1, arcadeOn: false, rainSoon: false, seed: 9, weatherMode: 'wet' });
check(!r4.log.some((l) => l.bank === 'rain'), `wet start: no "here's the rain" call (${r4.log.filter((l) => l.bank === 'rain').length})`);

// lead change across the races (Arcade shuffles the order; one of them must see it)
const all = [...r1.log, ...r2.log, ...r3.log];
console.log(`  real lead changes on track: ${[r1, r2, r3].map((r) => r.leadChanges).join(', ')}`);
// AI races are not bit-for-bit repeatable, and with 12 cars the quickest driver on pole often leads throughout:
// require the call whenever the lead really changed (held 2 s) in at least one of the races.
const realLead = r1.leadChanges + r2.leadChanges + r3.leadChanges;
check(realLead === 0 || all.some((l) => /lead_change|player_lead|player_lost_lead|start_steal/.test(l.bank)), `a lead change is called (${all.filter((l) => /lead_change|player_lead|player_lost_lead|start_steal/.test(l.bank)).length} times across 3 races)`);

// the intro counts the field: "Twelve cars" for the full grid
{
  const T = buildTrack();
  const cars = DRIVERS.map((d, k) => Object.assign(makeCar(T, (T.n - 10 - k * 4) % T.n, 0), { name: d.name, livery: d.livery, player: !!d.player, laps: -1 }));
  const counted = [];
  for (let seed = 1; seed <= 40; seed++) {
    const com = new Commentary({ seed });
    com.reset({ cars, T, circuit: CIRCUITS[0], totalLaps: 3 });
    for (let k = 0; k < 600 && !com.log.length; k++) com.update(1 / 120, { state: 'countdown', raceT: 0 });
    const t = com.log[0]?.text || '';
    if (/\b(cars|bikes)\b/.test(t)) counted.push(t);
  }
  check(counted.length > 0 && counted.every((t) => /\btwelve cars\b/i.test(t)) && counted.some((t) => /^Twelve cars/.test(t)),
    `the intro counts the 12-car field (${counted.length} intros, e.g. "${counted.find((t) => /^Twelve/.test(t)) || counted[0]}")`);
}

// commentary off: silent
{
  const T = buildTrack();
  const cars = DRIVERS.map((d, k) => Object.assign(makeCar(T, (T.n - 10 - k * 4) % T.n, 0), { name: d.name, livery: d.livery, player: !!d.player, laps: -1 }));
  const com = new Commentary({ seed: 1, enabled: false });
  com.reset({ cars, T, circuit: CIRCUITS[0], totalLaps: 3 });
  for (let k = 0; k < 600; k++) com.update(1 / 120, { state: k < 300 ? 'countdown' : 'race', raceT: k / 120 });
  check(com.log.length === 0, 'commentary off says nothing');
}

// THROW: when the play-by-play throws to the analyst ("Marisol, your thoughts?") she always answers, within the
// next three lines (big news may cut in first, as on TV)
{
  const THROW = /(Marisol\?|What did you make of that, Marisol\?|Marisol, your thoughts\?|Talk us through it, Marisol\.|How about that, Marisol\?|Did you see that, Marisol\?|Marisol, help me out here\.)$/;
  let throws = 0, answered = 0;
  for (const L of [r1.log, r2.log, r3.log]) L.forEach((l, k) => {
    if (l.speaker !== 'lead' || !THROW.test(l.text)) return;
    throws++;
    if (L.slice(k + 1, k + 4).some((x) => x.speaker === 'colour')) answered++;
    else console.log('  unanswered throw:', L.slice(k, k + 4).map((x) => `[${x.t?.toFixed?.(1) ?? ''} ${x.speaker} ${x.key ?? ''}] ${x.text}`).join(' | '));
  });
  check(answered === throws, `every throw to the analyst is answered (${answered} of ${throws})`);
}
// FACTS: a queued line whose facts changed before it could be spoken is dropped, not read out
{
  const circ = CIRCUITS.find((c) => c.id === 'lakeside-park');
  const T = buildTrack(circ.layout, circ);
  const cars = DRIVERS.map((d, k) => Object.assign(makeCar(T, (T.n - 10 - k * 4) % T.n, 0), { name: d.name, livery: d.livery, player: !!d.player, laps: -1 }));
  const com = new Commentary({ seed: 2 });
  com.reset({ cars, T, circuit: circ, totalLaps: 3 });
  com.started = true; com.order = cars.slice();
  let leader = cars[0];
  com._say('start_hold', { pri: 9, ttl: 10, vars: { A: cars[0], t1: 'Turn 1' }, valid: () => com.order[0] === leader });
  leader = cars[1];                     // the order changes before the line gets out
  com._flush(false);
  check(!com.log.some((l) => l.bank === 'start_hold') && com.dropped.some((d) => d.bank === 'start_hold' && /no longer true/.test(d.why)), 'a start call whose leader lost the lead is dropped, not spoken');
  com._say('start_hold', { pri: 9, ttl: 10, vars: { A: cars[1], t1: 'Turn 1' }, valid: () => com.order[0] === cars[0] });
  com._flush(false);
  check(com.log.some((l) => l.bank === 'start_hold'), 'a start call that still holds is spoken');
  // inside a pass call, A ahead of B is checked automatically at speak time
  const com2 = new Commentary({ seed: 3 });
  com2.reset({ cars, T, circuit: circ, totalLaps: 3 });
  com2.started = true; com2.order = cars.slice();
  com2._passing = true; com2._ev = 0;
  com2._say('pass', { pri: 5, ttl: 3.5, vars: { A: cars[2], B: cars[3], where: 'into Turn 1', pos: 'P3', posw: 'third' } });
  com2._passing = false; com2._ev = null;
  com2.order = [cars[0], cars[1], cars[3], cars[2], ...cars.slice(4)];   // B took the place straight back
  com2._flush(false);
  check(!com2.log.some((l) => l.bank === 'pass'), 'a pass that was undone before it could be called is dropped');
}

if (!PRINT) {
  console.log('\n-- sample transcript (arcade lakeside) --');
  for (const l of r1.log) console.log(`  [${l.t.toFixed(1).padStart(6)}s L${l.lap}] ${l.name}: ${l.text}`);
}
// the UI (captions, voice gating, cancel, duck) has its own stubbed test; run it here too
{
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [new URL('./commentary-ui.mjs', import.meta.url).pathname], { encoding: 'utf8' });
  const n = (r.stdout.match(/^PASS/gm) || []).length;
  check(r.status === 0, `commentary UI checks (tests/commentary-ui.mjs): ${n} passed${r.status ? '\n' + r.stdout.split('\n').filter((l) => /^FAIL/.test(l)).join('\n') : ''}`);
}
console.log(fails ? `\n${fails} check(s) failed` : '\nAll commentary checks passed');
process.exit(fails ? 1 : 0);
