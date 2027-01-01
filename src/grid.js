// The starting grid, shared by the race (main.js), the painted grid boxes (world.js) and the tests.
// Two staggered columns: slot k stands 10 + 8k metres behind the line, left (-3.5 m) for odd
// positions (1, 3, 5 ...) and right (+3.5 m) for even ones, so each row of two is 16 m long.
// 12 slots = 98 m of grid; every circuit has at least 230 m of straight behind the line.
export const GRID_SLOTS = 12;
export const GRID_FRONT = 10, GRID_GAP = 8, GRID_LAT = 3.5;

// Track sample index and lateral offset of grid slot k (0 = pole) on track T.
export function gridSlot(T, k) {
  const i = ((T.n - Math.round((GRID_FRONT + k * GRID_GAP) / T.ds)) % T.n + T.n) % T.n;
  return { i, lat: k % 2 ? GRID_LAT : -GRID_LAT };
}
