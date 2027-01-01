// The booth's emotion layer: moods, reactions, and voice prosody.
import { moodOf, humanize, prosody } from '../src/booth-voice.js';

let fails = 0, n = 0;
const check = (ok, msg) => { n++; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); };
let seed = 7; const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

check(moodOf('winner_you', 9).mood === 'joy' && moodOf('winner_you', 9).heat === 3, 'winning the race is pure joy, full volume');
check(moodOf('player_lost_lead', 8).mood === 'heartbreak', 'losing the lead is heartbreak');
check(moodOf('wall_big', 8).mood === 'shock' && moodOf('wall_big', 8).heat === 3, 'a big crash is a shock');
check(moodOf('photo', 8).mood === 'tension', 'a photo finish is tension');
check(moodOf('lead_change', 8).mood === 'hype', 'a new leader is hype');
check(moodOf('idle_gap', 2).heat === 0, 'gap chatter stays calm');
check(moodOf('c_lead_change', 6, 'colour', { mood: 'hype', heat: 3 }).heat <= 2, 'the analyst is calmer than the lead voice');

// humanize keeps every fact: the template line is still there, word for word (bar the first letter and end punctuation)
const samples = ['Okafor takes the lead at Turn 3.', 'You pass Haddad for fifth.', 'The gap is 0.4 seconds.', 'Haddad has lost the front wing!'];
const moods = ['hype', 'joy', 'heartbreak', 'shock', 'tension', 'calm'];
let kept = true, reacted = 0, total = 0;
for (const m of moods) for (const h of [0, 1, 2, 3]) for (const sp of ['lead', 'colour']) for (const t of samples) {
  const { text } = humanize(t, { mood: m, heat: h, speaker: sp, rng });
  total++; if (text !== t) reacted++;
  const core = t.slice(1).replace(/[.!]$/, '');
  if (!text.includes(core)) { kept = false; console.log('  lost:', t, '->', text); }
}
check(kept, `reactions never change names or numbers (${total} lines)`);
check(reacted / total > 0.35, `lines sound human: ${Math.round(100 * reacted / total)}% get a reaction or new punctuation`);
const hot = humanize('Okafor wins at Lakeside Park.', { mood: 'hype', heat: 3, speaker: 'lead', rng: () => 0.01 }).text;
check(/!/.test(hot) && hot !== 'Okafor wins at Lakeside Park.', `a big moment is shouted: "${hot}"`);
const sad = humanize('You drop to seventh.', { mood: 'heartbreak', heat: 2, speaker: 'lead', rng: () => 0.01 }).text;
check(/no|ouch|dear|hurts|agh/i.test(sad), `a player loss sounds gutted: "${sad}"`);
const calm = humanize('The gap is steady.', { mood: 'calm', heat: 0, speaker: 'lead', rng }).text;
check(calm === 'The gap is steady.', 'calm chatter is left alone');
const recent = ['OH MY WORD!'];
const again = humanize('Okafor leads.', { mood: 'hype', heat: 3, speaker: 'lead', rng: () => 0.0, recent }).text;
check(!again.startsWith('OH MY WORD!'), 'the same reaction is not used twice in a row');

const p3 = prosody({ mood: 'hype', heat: 3, speaker: 'lead' }), p1 = prosody({ mood: 'calm', heat: 1, speaker: 'lead' });
const pb = prosody({ mood: 'heartbreak', heat: 2, speaker: 'lead' });
check(p3.rate > p1.rate && p3.pitch > p1.pitch, `excited voice is faster and higher (${p3.rate}/${p3.pitch} vs ${p1.rate}/${p1.pitch})`);
check(pb.rate < p1.rate && pb.pitch < p1.pitch, `gutted voice is slower and lower (${pb.rate}/${pb.pitch})`);

console.log(fails ? `\n${fails} of ${n} check(s) failed` : `\nPASS booth voice (${n} checks)`);
process.exit(fails ? 1 : 0);
