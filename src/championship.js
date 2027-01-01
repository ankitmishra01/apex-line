// Championship: a season of races on the circuits in a fixed order (every circuit in the list, or a short
// season of four spread evenly through it), Grand Prix rules, points per finishing position, saved in localStorage so it survives reloads.
// Works for any grid size: nothing here assumes how many drivers there are.

export const SEASON_KEY = 'apex-line-season';

// Points for each finishing position (index 0 = winner). Ten or more starters: the top ten score
// 25-18-15-12-10-8-6-4-2-1. Smaller grids use 10-8-6-5-4-3-2-1 for the top places, so the last
// starter of a small grid still scores when the grid has eight or fewer.
const BIG = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const SMALL = [10, 8, 6, 5, 4, 3, 2, 1];
export function pointsTable(n) {
  n = Math.max(1, Math.floor(n) || 1);
  return (n >= 10 ? BIG : SMALL).slice(0, n);
}
export const pointsFor = (pos, n) => pointsTable(n)[pos] || 0;

// circuits: ids in the season's fixed order; drivers: [{ name, color, player? }]
export function newSeason({ circuits, drivers, short = false, vehicle = 'car', laps = 3, difficulty = 0.96 }) {
  const n = circuits.length, SHORT = Math.min(4, n);
  const order = short ? Array.from({ length: SHORT }, (_, k) => circuits[Math.floor(k * n / SHORT)]) : circuits.slice();
  return {
    v: 1, order, round: 0, vehicle, laps, difficulty, short: !!short, started: Date.now(),
    drivers: drivers.map((d) => ({ name: d.name, color: d.color, player: !!d.player, points: 0, wins: 0, podiums: 0, finishes: [] })),
    races: [],
  };
}
export const seasonDone = (s) => !!s && s.round >= s.order.length;
export const nextCircuit = (s) => (s && !seasonDone(s) ? s.order[s.round] : null);

// result: driver names in finishing order (all starters). Unknown names (a grid that grew mid-season)
// join the table with zero points. Returns the points scored this race by name.
export function applyResult(s, result) {
  if (seasonDone(s)) return {};
  const n = result.length, scored = {};
  result.forEach((name, pos) => {
    let d = s.drivers.find((x) => x.name === name);
    if (!d) { d = { name, color: 0x888888, player: false, points: 0, wins: 0, podiums: 0, finishes: [] }; s.drivers.push(d); }
    const p = pointsFor(pos, n);
    d.points += p; scored[name] = p;
    if (pos === 0) d.wins++;
    if (pos < 3) d.podiums++;
    d.finishes.push(pos + 1);
  });
  s.races.push({ circuit: s.order[s.round], result: result.slice() });
  s.round++;
  return scored;
}

// Sorted table: points, then wins, then count-back on best finishes, then name.
export function standings(s) {
  const best = (d) => { const f = [...d.finishes].sort((a, b) => a - b); return f; };
  return [...s.drivers].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const fa = best(a), fb = best(b);
    for (let i = 0; i < Math.max(fa.length, fb.length); i++) {
      const x = fa[i] ?? 1e9, y = fb[i] ?? 1e9;
      if (x !== y) return x - y;
    }
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
}

export function saveSeason(st, s) {
  try { if (s) st.setItem(SEASON_KEY, JSON.stringify(s)); else st.removeItem(SEASON_KEY); return true; } catch { return false; }
}
// validIds: circuit ids that exist now; a season naming any other circuit is dropped.
// validNames: the current field's driver names; a season saved with a different field (e.g. an old
// 6-driver season after the grid grew to 12) is dropped rather than scored with stand-in drivers.
export function loadSeason(st, validIds = null, validNames = null) {
  try {
    const s = JSON.parse(st.getItem(SEASON_KEY) || 'null');
    if (!s || s.v !== 1 || !Array.isArray(s.order) || !s.order.length || !Array.isArray(s.drivers)) return null;
    if (!Number.isInteger(s.round) || s.round < 0 || s.round > s.order.length) return null;
    if (validIds && !s.order.every((id) => validIds.includes(id))) return null;
    if (!['car', 'bike', 'truck', 'stock'].includes(s.vehicle)) return null;   // STOCK
    if (validNames && (s.drivers.length !== validNames.length || !validNames.every((n) => s.drivers.some((d) => d && d.name === n)))) return null;
    return s;
  } catch { return null; }
}
