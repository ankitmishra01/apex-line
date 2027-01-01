// Weather: dry, wet, or changeable (rain may arrive part-way through a race, at random).
// State, all 0..1:
//   rain      how hard it is raining now
//   wet       water on the track (rises while it rains, falls slowly once it stops)
//   lineDry   how much drier the racing line is than the rest of the track (a dry line forms as cars clear it)
//   overcast  cloud cover (builds before rain arrives, so the sky warns you)
// Physics reads T.wet and T.lineDry, so rain changes grip for every car, the player, AI, cars and bikes alike.
export const WEATHER_MODES = ['changeable', 'dry', 'wet'];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// raceSecs: rough race length, so rain lands part-way through rather than after the flag.
// precip (space circuits): 'rain' (default), 'dust' or 'ash' (storms that use the same state machine: rain = how
// hard it blows, wet = grit on the track) or 'none' (airless worlds: always dry).
export const PRECIP_WORDS = {
  rain: { now: 'Rain', on: 'Wet', some: 'Damp', start: 'Rain! Grip is dropping', clear: 'Rain easing: a dry line will form' },
  dust: { now: 'Dust storm', on: 'Dusty', some: 'Dusty', start: 'Dust storm! Visibility and grip dropping', clear: 'Storm passing: the line will clear' },
  ash: { now: 'Ash storm', on: 'Ash', some: 'Ashy', start: 'Ash storm! Grip is dropping', clear: 'Ash settling: the line will clear' },
};
export function createWeather({ mode = 'changeable', seed = (Math.random() * 2 ** 32) >>> 0, raceSecs = 300, chance = 0.35, precip = 'rain' } = {}) {
  if (precip === 'none') mode = 'dry';
  const rng = mulberry(seed);
  const w = { precip, words: PRECIP_WORDS[precip] || PRECIP_WORDS.rain, mode, seed, rain: 0, wet: 0, lineDry: 0, overcast: 0, target: 0, plan: null, t: 0 };
  if (mode === 'wet') {
    w.rain = w.target = 0.65 + rng() * 0.3; w.wet = 1; w.overcast = 1;
    w.plan = { start: 0, end: Infinity, peak: w.rain };
  } else if (mode === 'changeable' && rng() < chance) {
    const start = raceSecs * (0.15 + rng() * 0.45);
    const len = 40 + rng() * 140;                   // some showers pass, some set in for the rest of the race
    w.plan = { start, end: rng() < 0.55 ? start + len : Infinity, peak: 0.45 + rng() * 0.55 };
  }
  // events: 'rain' when rain starts to fall, 'clearing' when it stops
  let raining = w.rain > 0.12;
  w.update = (dt, running) => {
    if (!w.plan) return null;
    if (running) w.t += dt;
    const p = w.plan, t = w.t;
    const inRain = t >= p.start && t < p.end;
    w.target = inRain ? p.peak : 0;
    // clouds roll in ~25 s before the first drops and thin out ~40 s after the last
    const cloud = inRain ? 1 : t < p.start ? Math.max(0, 1 - (p.start - t) / 25) : Math.max(0, 1 - (t - p.end) / 40);
    w.overcast += (Math.max(cloud, w.target) - w.overcast) * Math.min(1, dt / 4);
    w.rain += Math.sign(w.target - w.rain) * Math.min(Math.abs(w.target - w.rain), dt / 20); // ~20 s to build or ease
    // water: fills in about 30 s of steady rain, drains/dries over about 2.5 minutes
    if (w.rain > 0.05) w.wet = Math.min(1, w.wet + dt * w.rain / 30);
    else w.wet = Math.max(0, w.wet - dt / 150);
    // a dry line appears when the rain is light or stopped and cars keep running on it
    const dryTarget = w.rain < 0.25 && w.wet > 0 ? 1 : 0;
    w.lineDry += (dryTarget - w.lineDry) * Math.min(1, dt / (dryTarget ? 45 : 10));
    let ev = null;
    if (!raining && w.rain > 0.12) { raining = true; ev = 'rain'; }
    else if (raining && w.rain < 0.05) { raining = false; ev = 'clearing'; }
    return ev;
  };
  // grip multiplier on the racing line (what the AI plans with)
  w.grip = (WM = 0.32) => 1 - WM * w.wet * (1 - 0.7 * w.lineDry);
  w.label = () => (w.wet < 0.08 ? 'Dry' : w.wet < 0.45 || w.lineDry > 0.6 ? (w.precip === 'rain' || !w.words ? 'Damp' : w.words.some) : (w.precip === 'rain' || !w.words ? 'Wet' : w.words.on));
  return w;
}
