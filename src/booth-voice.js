// The booth's emotions. Pure functions (no DOM), so Node tests can run them.
// moodOf() reads what a line is about and returns { mood, heat }:
//   mood: hype | joy | heartbreak | shock | tension | calm
//   heat: 0 (chat) .. 3 (out of the seat)
// humanize() then turns a flat template line into something a person would shout or mutter:
// reactions before it, a kicker after it, punctuation that matches the moment. It never changes
// names, numbers or facts; it only adds words around the line.

const has = (bank, ...keys) => keys.some((k) => bank === k || bank.startsWith(k));

export function moodOf(bank, pri = 4, speaker = 'lead', prev = null) {
  const you = /_you\b|_you\d|you_/.test(bank) || /^player_/.test(bank) || /^(winner_you|podium_you)/.test(bank);
  let mood = 'calm', heat = 1;
  if (has(bank, 'player_lost_lead', 'start_steal_you', 'wall_big_you', 'crash_bike_you')) { mood = 'heartbreak'; heat = 3; }
  else if (has(bank, 'player_passed', 'start_player_down', 'lap1_player_down', 'spin_you', 'puncture_you', 'wall_you', 'contact_you', 'wing_you', 'pit_in_you', 'hit_on_you', 'you_result_down')
    || (bank.startsWith('dmg_') && you)) { mood = 'heartbreak'; heat = 2; }
  else if (has(bank, 'winner_you', 'photo_you', 'podium_you1', 'player_lead', 'lap_lead_you', 'final_lap_you_lead', 'you_result_win', 'you_result_pole')) { mood = 'joy'; heat = 3; }
  else if (bank === 'player_pass' || has(bank, 'player_pass_multi', 'podium_you', 'start_player_up', 'lap1_player_up', 'you_pb', 'fastest_lap_you', 'start_hold_you', 'you_result_up', 'hit_by_you', 'idle_you_closing')) { mood = 'joy'; heat = 2; }
  else if (has(bank, 'ack', 'q_chat', 'c_chat')) { mood = 'calm'; heat = 1; }
  else if (has(bank, 'wall_big', 'contact_big', 'crash_bike')) { mood = 'shock'; heat = 3; }
  else if (has(bank, 'spin', 'puncture', 'wall', 'contact', 'wing', 'dmg_smoke', 'dmg_wheel', 'hit_', 'storm')) { mood = 'shock'; heat = 2; }
  else if (has(bank, 'photo', 'final_lap_close')) { mood = 'tension'; heat = 3; }
  else if (has(bank, 'battle', 'final_lap', 'rain', 'wet_deep')) { mood = 'tension'; heat = 2; }
  else if (has(bank, 'lead_change', 'lead_back', 'winner', 'start_steal')) { mood = 'hype'; heat = 3; }
  else if (has(bank, 'lights', 'pass', 'fastest_lap', 'start_hold', 'lap_lead')) { mood = 'hype'; heat = 2; }
  else if (has(bank, 'intro')) { mood = 'hype'; heat = 1; }
  else if (has(bank, 'idle', 'dry', 'clearing', 'clouds', 'clear_', 'pit_', 'dmg_slow')) { mood = 'calm'; heat = 0; }
  if (pri >= 9 && heat < 3) heat++;
  // the analyst is the calmer voice, but she catches the mood of the line she is answering
  if (speaker === 'colour') {
    if (bank.startsWith('c_') && prev && prev.mood) { mood = prev.mood; heat = Math.max(0, Math.min(2, (prev.heat ?? 1) - 1)); }
    else heat = Math.min(heat, 2);
  }
  return { mood, heat };
}

// Reactions said BEFORE the line, by mood and heat. Kept short so the caption stays readable.
const PRE = {
  hype: {
    3: ['OH MY WORD!', 'HERE IT IS!', 'Are you kidding me?!', 'WOW!', 'Ohhh, YES!', 'Unbelievable!', 'Oh, would you look at THAT!'],
    2: ['Oh!', 'Ooh!', 'Here we go!', 'Look at this!', 'Lovely!', 'Yes!'],
    1: ['Right,', 'Now then,', 'Okay,'],
  },
  joy: {
    3: ['YES! YES! YES!', 'OH, GET IN THERE!', 'WHAT A DRIVE!', 'Oh, you beauty!', 'SENSATIONAL!'],
    2: ['Oh, lovely!', 'Brilliant!', 'Yes!', 'Get in!', 'Oh, nicely done!'],
    1: ['Nice,', 'Good stuff,'],
  },
  heartbreak: {
    3: ['Oh, NO!', 'Oh, that is HEARTBREAKING!', 'NOOO!', 'Oh, that is brutal!'],
    2: ['Ohh, no...', 'Ouch.', 'Oh dear.', 'Ooh, that hurts.', 'Agh!'],
    1: ['Hmm.', 'Ah.'],
  },
  shock: {
    3: ['OHHH! BIG ONE!', 'WHOA! WHOA!', 'OH MY GOODNESS!', 'Oh, that is a HUGE hit!'],
    2: ['Whoa!', 'Oh! Trouble!', 'Ooh!', 'Oh, no!', 'Wait, what?!'],
    1: ['Oh,'],
  },
  tension: {
    3: ['Hold your breath...', 'I can hardly watch!', 'This is it! THIS IS IT!', 'Oh, my heart!'],
    2: ['Here we go...', 'Ooh, this is tense.', 'Edge of your seat stuff!'],
    1: ['Watch this,'],
  },
  calm: { 3: [], 2: [], 1: ['Well,'] },
};

// Kickers said AFTER the line.
const POST = {
  hype: { 3: ['What a moment!', 'Incredible scenes!', 'The place is ROCKING!', 'You could not write it!'], 2: ['Lovely stuff.', 'Game on!', 'Great racing!'] },
  joy: { 3: ['Absolutely magnificent!', 'Take a bow!', 'What a performance!'], 2: ['Keep it going!', 'Lovely driving.'] },
  heartbreak: { 3: ['That is cruel.', 'You have to feel for them.'], 2: ['Dig in, there is time yet.', 'Shake it off.'] },
  shock: { 3: ['I hope everyone is okay!', 'That is carnage!'], 2: ['Messy!', 'That will cost time.'] },
  tension: { 3: ['Nobody breathe!', 'Who wants it more?!'], 2: ['This could go either way.', 'Inch perfect, both of them.'] },
  calm: {},
};

// The analyst's human bits.
const COLOUR_PRE = {
  2: ['Callum, I nearly spilled my coffee!', 'Ha! I have got goosebumps.', 'Honestly, my heart is going!', 'Oh, I LOVED that.'],
  1: ['Honestly,', 'I tell you what,', 'You know what,', 'See, Callum,', 'Mind you,', 'Ha!', 'Look,', 'Callum,', 'Yeah, and', 'Exactly, and', 'Right, and'],
  0: ['For me,', 'I think', 'To be fair,'],
};

// Words that can be lower-cased after a reaction that ends in a comma ("Right, the gap is...").
const SOFT = new Set(['the', 'and', 'a', 'an', 'that', 'this', 'it', 'there', 'here', 'what', 'they', 'he', 'she', 'you', 'we', 'no', 'one', 'two',
  'good', 'clean', 'brilliant', 'great', 'slow', 'look', 'lights', 'five', 'go', 'everyone', 'nobody', 'cold', 'grip', 'first', 'end', 'lap', 'holding',
  'steady', 'bit', 'not', 'fantastic', 'tidy', 'big', 'huge', 'into', 'out', 'off', 'on', 'plenty', 'time', 'still', 'just', 'now', 'so', 'once']);

const pick = (list, rng, recent) => {
  if (!list || !list.length) return null;
  const fresh = list.filter((x) => !recent.includes(x));
  const pool = fresh.length ? fresh : list;
  return pool[Math.floor(rng() * pool.length) % pool.length];
};

// Does the line already open with its own reaction?
const OPENS_HOT = /^(oh|ooh|wow|whoa|what|yes|no|ha|unbelievable|incredible|go,|five reds|here we go|look at|lights out|and it is|brilliant|lovely|great|spot on)/i;

// Spoken English: "it is" -> "it's". Only before another word, so "where it is." stays whole.
const CONTRACT = [
  [/\b(it|that|there|here|what|who|he|she) is\b(?=\s+[a-z0-9])/gi, "$1's"],
  [/\b(you|they|we) are\b(?=\s+[a-z0-9])/gi, "$1're"],
  [/\bI am\b(?=\s)/g, "I'm"],
  [/\b(I|you|we|they) have\b(?=\s+(been|got|gained|lost|made|picked|caught|done|had|seen|to|just|dropped|taken|slipped|launched|beaten))/gi, "$1've"],
  [/\b(is|are|was|were|do|does|did|has|have|had|would|could|should) not\b/gi, "$1n't"],
  [/\bcannot\b/gi, "can't"], [/\bwill not\b/gi, "won't"], [/\blet us\b/gi, "let's"],
  [/\b(I|you|we|they|he|she|it|that) will\b(?=\s+[a-z])/gi, "$1'll"],
];
export function speak(t) {
  let x = t;
  for (const [re, rep] of CONTRACT) x = x.replace(re, (m, a) => {
    const out = rep.replace('$1', a);
    return /^[A-Z]/.test(m) && out.charAt(0) !== out.charAt(0).toUpperCase() ? out.charAt(0).toUpperCase() + out.slice(1) : out;
  });
  return x.replace(/\bIsn't\b/g, "Isn't");
}

export function humanize(text, { mood = 'calm', heat = 1, speaker = 'lead', rng = Math.random, recent = [], bank = '' } = {}) {
  let t = String(text).trim();
  t = speak(t);
  if (/^(ack|q_chat|c_chat)/.test(bank)) return { text: t, used: [] };   // the banter is already written to sound human
  if (!t) return { text: t, used: [] };
  const used = [];
  // punctuation that matches the moment
  if (heat >= 2 && /\.$/.test(t) && !/\.\.\.$/.test(t)) t = t.replace(/\.$/, '!');
  if (heat >= 3 && mood !== 'heartbreak' && !/!$/.test(t) && !/\?$/.test(t)) t += '!';
  // a reaction before the line
  let pre = null;
  if (speaker === 'colour') {
    const p = heat >= 2 ? 0.7 : heat === 1 ? 0.6 : 0.35;
    if (rng() < p) pre = pick(COLOUR_PRE[Math.min(2, heat)], rng, recent);
  } else if (!OPENS_HOT.test(t)) {
    const p = heat >= 3 ? 0.9 : heat === 2 ? 0.6 : heat === 1 ? 0.2 : 0;
    if (rng() < p) pre = pick(PRE[mood]?.[heat] || PRE[mood]?.[Math.min(heat, 2)], rng, recent);
  }
  if (pre && /,$|^I think$| and$/.test(pre) && !SOFT.has(t.split(/[\s,!.?]/)[0].toLowerCase())) pre = null;   // never "I tell you what, Nice."
  if (pre) {
    used.push(pre);
    if (/,$| and$/.test(pre)) {
      const first = t.split(/[\s,!.?]/)[0];
      if (SOFT.has(first.toLowerCase())) t = t.charAt(0).toLowerCase() + t.slice(1);
      t = `${pre} ${t}`;
    } else if (/^I think$/.test(pre)) {
      const first = t.split(/[\s,!.?]/)[0];
      t = SOFT.has(first.toLowerCase()) ? `${pre} ${t.charAt(0).toLowerCase()}${t.slice(1)}` : `${pre} ${t}`;
    } else t = `${pre} ${t}`;
  }
  // a kicker after the big ones (lead voice only; the analyst gets the last word anyway)
  if (speaker === 'lead' && heat >= 2 && !(mood === 'tension' && !/battle|photo|final/.test(bank))) {
    const p = heat >= 3 ? 0.45 : 0.18;
    if (rng() < p) {
      const post = pick(POST[mood]?.[heat] || POST[mood]?.[2], rng, recent);
      if (post) { used.push(post); t = `${t} ${post}`; }
    }
  }
  return { text: t, used };
}

// How the voice should sound: faster and higher when excited, slower and lower when gutted.
export function prosody({ mood = 'calm', heat = 1, speaker = 'lead' } = {}) {
  let rate = speaker === 'lead' ? 1.02 : 0.96, pitch = speaker === 'lead' ? 1.0 : 0.95;
  rate += [-0.04, 0, 0.1, 0.2][heat] ?? 0;
  pitch += [-0.03, 0, 0.08, 0.16][heat] ?? 0;
  if (mood === 'heartbreak') { rate -= 0.12; pitch -= 0.12; }
  if (mood === 'tension' && heat >= 2) { rate -= 0.05; }
  if (mood === 'joy') pitch += 0.05;
  return { rate: +Math.max(0.75, Math.min(1.45, rate)).toFixed(2), pitch: +Math.max(0.6, Math.min(1.5, pitch)).toFixed(2), volume: heat >= 2 ? 1 : 0.9 };
}
