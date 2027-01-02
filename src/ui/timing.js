// Player timing for the HUD: three sectors a lap (split by distance), personal-best sector and lap times this
// race, the live delta to your best lap, and the gaps to the cars directly ahead and behind.
// Pure logic, no DOM: main.js feeds it the player's distance round the lap and the race clock.

export const SECTORS = 3;

// Sector index for a distance s round a lap of length L (0, 1 or 2).
export const sectorOf = (s, L) => Math.max(0, Math.min(SECTORS - 1, Math.floor((((s % L) + L) % L) / L * SECTORS)));

// A sector or lap time compared with the best so far: 'pb' (new personal best), 'slower', or 'first' (nothing to beat).
export function grade(t, best) {
  if (!isFinite(t)) return 'none';
  if (!isFinite(best)) return 'first';
  return t < best - 1e-6 ? 'pb' : 'slower';
}

// Signed gap text: +0.42 / −0.42 (a real minus sign, so it reads in any font), 2 decimals under a minute.
export function signed(d, dp = 2) {
  if (!isFinite(d)) return '';
  return `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(dp)}`;
}

export class LapTiming {
  constructor(L) { this.L = L; this.reset(); }
  reset() {
    this.best = Array(SECTORS).fill(Infinity);   // best time for each sector this race
    this.cur = Array(SECTORS).fill(NaN);         // this lap's sector times so far
    this.bestLapSectors = null;                  // cumulative sector marks of the best complete lap
    this.marks = [];                             // this lap's cumulative marks
    this.sector = -1; this.lapStart = 0; this.sectorStart = 0; this.bestLap = Infinity; this.events = [];
  }
  // at the line (the player's lap counter just went up, or the race started): t = race time
  startLap(t) { this.lapStart = t; this.sectorStart = t; this.sector = 0; this.cur.fill(NaN); this.marks = []; }
  // every step: s = distance round the lap, t = race time. Returns nothing; events pile up in this.events.
  update(s, t) {
    if (this.sector < 0) return;
    const k = sectorOf(s, this.L);
    // only step forwards one sector at a time (a spin backwards over a boundary does not count)
    if (k === this.sector + 1) this.closeSector(t);
  }
  closeSector(t) {
    const k = this.sector, dt = t - this.sectorStart;
    this.cur[k] = dt; this.marks[k] = t - this.lapStart;
    const g = grade(dt, this.best[k]);
    const ref = this.bestLapSectors ? this.bestLapSectors[k] : NaN;
    this.events.push({ type: 'sector', sector: k, time: dt, grade: g, delta: isFinite(ref) ? this.marks[k] - ref : NaN, prevBest: this.best[k] });
    if (dt < this.best[k]) this.best[k] = dt;
    this.sector = k + 1; this.sectorStart = t;
  }
  // the lap just finished at race time t with lap time lap (the last sector closes here)
  endLap(t, lap) {
    if (this.sector === SECTORS - 1) this.closeSector(t);
    const g = grade(lap, this.bestLap);
    this.events.push({ type: 'lap', time: lap, grade: g, delta: isFinite(this.bestLap) ? lap - this.bestLap : NaN });
    if (lap < this.bestLap && this.marks.length === SECTORS) { this.bestLap = lap; this.bestLapSectors = this.marks.slice(); }
    else if (lap < this.bestLap) this.bestLap = lap;
  }
  take() { const e = this.events; this.events = []; return e; }
}

// The cars directly ahead and behind the player in the running order, with the time gap to each.
// order: cars sorted by race progress; gapOf(c): seconds behind the leader (interval timing), or NaN.
export function neighbours(order, player, gapOf) {
  const k = order.indexOf(player);
  if (k < 0) return { ahead: null, behind: null };
  const me = gapOf(player);
  const pick = (c) => {
    if (!c) return null;
    const g = gapOf(c);
    return { car: c, gap: isFinite(g) && isFinite(me) ? Math.abs(me - g) : NaN };
  };
  return { ahead: pick(order[k - 1]), behind: pick(order[k + 1]) };
}

// Live gap to the leader for the position tower: how long ago the first car was where this car is now. first is a
// Map of split index -> race time the first car reached it (SPLITS per lap); laps/s place the car; t is the race
// clock. First-arrival times only grow with distance, so a car further back always gets a bigger gap and the tower
// reads in order. null before the car has crossed the line (grid order).
export function gapToLeader(first, laps, s, L, splits, t) {
  if (laps < 0) return null;
  const x = (s / L) * splits, k = laps * splits + Math.floor(x), f = x - Math.floor(x);
  const t0 = first.get(k);
  if (t0 == null) return null;
  const t1 = first.get(k + 1);
  const at = t1 != null ? t0 + f * (t1 - t0) : Math.min(t, t0 + f * Math.max(0, t - t0));
  return Math.max(0, t - at);
}
