// Look of each region: ground, barriers, vegetation, backdrop and water.
// mown: true = cut lawns with light and dark stripes near the track (materials.js mowStripes).
export const THEMES = {
  alpine: {
    grade: { lift: [0, 0.005, 0.015], gain: [0.98, 1.0, 1.03], sat: 1.05 },
    mown: true, ground: '#467030', groundSpread: 70, water: 0x2f6f8f,
    barrier: ['#1f4fa3', '#f2f4f7'], kerb: ['#d8202a', '#f4f4f4'],
    trees: { kind: 'pine', colors: [0x2f6b2a, 0x285e25, 0x3a7a30], count: 520 },
    backdrop: { kind: 'mountains', color: 0x6d7a88, snow: true },
    tint: { day: [0x3d8fe0, 0xbad9f2], sunset: [0x2b3f7c, 0xf2a06a] },
  },
  'desert-night': {
    grade: { lift: [0.01, 0.005, 0], gain: [1.04, 1.0, 0.94], sat: 1.08, bloom: 0.7 },
    ground: '#c9a46a', groundSpread: 50, water: null,
    barrier: ['#c8102e', '#f2f2f2'], kerb: ['#e63946', '#f4f4f4'],
    trees: { kind: 'palm', colors: [0x4f7d2d, 0x5d8a34], count: 140 },
    backdrop: { kind: 'dunes', color: 0xd4ab70 },
    floodlights: true,
    tint: { day: [0x4a90d9, 0xe9d7b5], sunset: [0x3a2d6b, 0xff9a4d] },
  },
  'harbour-city': {
    grade: { lift: [0, 0.008, 0.02], gain: [1.0, 0.99, 1.03], sat: 1.02, bloom: 0.75, vig: 0.34 },
    ground: '#6b6e73', groundSpread: 40, water: 0x23506e,
    barrier: ['#e8e8e8', '#2c66c8'], kerb: ['#d8202a', '#f4f4f4'], street: true,
    trees: { kind: 'round', colors: [0x3d7a35, 0x2f6b2a], count: 90 },
    backdrop: { kind: 'skyline' },
    floodlights: true,
    tint: { day: [0x5b9be0, 0xd6e3ef], sunset: [0x232a5c, 0xff8a5c] },
  },
  'tropical-coast': {
    grade: { gain: [1.0, 1.02, 1.0], sat: 1.14 },
    mown: true, ground: '#558a38', groundSpread: 60, water: 0x1d8fb0,
    barrier: ['#ffcc00', '#1b8a3a'], kerb: ['#1b8a3a', '#f4f4f4'],
    trees: { kind: 'palm', colors: [0x3f8f2f, 0x4fa03a], count: 420 },
    backdrop: { kind: 'hills', color: 0x3c7a3a },
    tint: { day: [0x2f8fe8, 0xc5e8f7], sunset: [0x30347a, 0xffa36b] },
  },
  'autumn-forest': {
    grade: { lift: [0.012, 0.004, 0], gain: [1.04, 1.0, 0.95], sat: 1.1 },
    mown: true, ground: '#5c7535', groundSpread: 70, water: null,
    barrier: ['#9b2226', '#f2f2f2'], kerb: ['#ca6702', '#f4f4f4'],
    trees: { kind: 'round', colors: [0xd9531e, 0xe8a317, 0xb5261e, 0xc4702a, 0x6b8f2f], count: 560 },
    backdrop: { kind: 'hills', color: 0x7b6a3a },
    tint: { day: [0x4f8fd6, 0xd7e3ee], sunset: [0x34306e, 0xf59a5b] },
  },
  outback: {
    grade: { lift: [0.012, 0.004, 0], gain: [1.05, 0.99, 0.92], sat: 1.08 },
    ground: '#b4603a', groundSpread: 60, water: null,
    barrier: ['#f2f2f2', '#2b2b2b'], kerb: ['#d8202a', '#f4f4f4'],
    trees: { kind: 'eucalypt', colors: [0x7b8f4a, 0x6b7f3e], count: 220 },
    backdrop: { kind: 'mesas', color: 0x9a4a2a },
    tint: { day: [0x3b86d8, 0xe6d2b8], sunset: [0x3a2f6a, 0xff9152] },
  },
  'south-asia': {
    grade: { lift: [0.006, 0.004, 0.002], gain: [1.03, 1.0, 0.97], sat: 1.04 },   // restrained: its sunset sky is warm enough on its own,
    ground: '#a39a5c', groundSpread: 60, water: 0x3f7f86,
    barrier: ['#ff9933', '#ffffff'], kerb: ['#ff9933', '#f4f4f4'],
    trees: { kind: 'banyan', colors: [0x3f6b2a, 0x4d7a30, 0x2f5a24, 0x5b7f2f], count: 300 },
    backdrop: { kind: 'hills', color: 0x9a7b4f },
    landmarks: 'south-asia',
    tint: { day: [0x4f8fd0, 0xe8d9b5], sunset: [0x3b2a6b, 0xff8c42] },
  },
  'cape-coast': {
    grade: { lift: [0, 0.004, 0.012], gain: [0.99, 1.0, 1.03], sat: 1.06 },
    mown: true, ground: '#6f7d4a', groundSpread: 55, water: 0x1f5f8b,
    barrier: ['#007a4d', '#ffb612'], kerb: ['#007a4d', '#f4f4f4'],
    trees: { kind: 'umbrella', colors: [0x2f5a2a, 0x3a6a30], count: 220 },
    backdrop: { kind: 'hills', color: 0x6b7058 },
    landmarks: 'cape',
    tint: { day: [0x2f86d8, 0xcfe4f2], sunset: [0x2a3470, 0xff9a5c] },
  },
  // ---- four more regions ----
  // Fjord country: dark cliffs into still water, waterfalls, red and ochre timber houses, snow on the tops,
  // a cold blue grade and the northern lights at dusk (sky.js buildAurora). Scenery: landmarks.js fjord().
  'nordic-fjord': {
    grade: { lift: [0, 0.008, 0.024], gain: [0.94, 0.99, 1.07], sat: 0.94, bloom: 0.75, vig: 0.32 },
    mown: true, ground: '#3f5a36', groundSpread: 60, water: 0x14303c,
    barrier: ['#b3261e', '#f2f2f2'], kerb: ['#c62828', '#f4f4f4'],
    trees: { kind: 'pine', colors: [0x1f3d26, 0x24452a, 0x2c4c2e, 0x1b3522], count: 380 },
    backdrop: { kind: 'fjord', color: 0x3b4046, snow: true },
    floodlights: true, aurora: { dir: -Math.PI / 2 },
    landmarks: 'fjord',
    tint: { day: [0x3f78b8, 0xb7cada], sunset: [0x1d2a5a, 0xe0907a] },
  },
  // Patagonian Andes: granite spires and a glacier over a turquoise lake, wind-bent shrubs and tussock grass
  // that sway in the wind, a deep clear sky. Scenery: landmarks.js patagonia().
  patagonia: {
    grade: { lift: [0, 0.004, 0.014], gain: [1.0, 1.0, 1.03], sat: 1.06, vig: 0.24 },
    ground: '#8c8a58', groundSpread: 55, water: 0x3fb4bf,
    barrier: ['#2b5fa8', '#f2f2f2'], kerb: ['#2b5fa8', '#f4f4f4'],
    trees: { kind: 'round', colors: [0x4f5f2c, 0x5a6a34, 0x46552a], count: 50 },
    backdrop: { kind: 'andes', color: 0x8a7a5c, snow: true },
    landmarks: 'patagonia',
    tint: { day: [0x1f6fd6, 0xc4dcf0], sunset: [0x26306e, 0xff9f6a] },
  },
  // East African savanna: golden grass, flat-topped acacias, red-earth run-off, termite mounds, herds on the
  // plain and a lone snow-capped volcano on the horizon. Golden hour by default. Scenery: landmarks.js savanna().
  savanna: {
    grade: { lift: [0.006, 0.003, 0], gain: [1.03, 1.0, 0.95], sat: 1.0, bloom: 0.62 },
    ground: '#b69a52', groundSpread: 55, water: null,
    barrier: ['#d2691e', '#f2f2f2'], kerb: ['#b5402a', '#f4f4f4'],
    trees: { kind: 'umbrella', colors: [0x5f6e2e, 0x6b7a34, 0x55652a], count: 160 },
    backdrop: { kind: 'savanna', color: 0xa88a4a },
    landmarks: 'savanna',
    tint: { day: [0x3f8ad6, 0xe6dcc0], sunset: [0x6a84ac, 0xf4c27c] },   // golden hour: dusty blue overhead, warm gold low
  },
  // Aegean hill town: whitewashed houses with blue doors stacked up the hill, narrow walled streets, a covered
  // section under the old town, a harbour with a lighthouse, cypresses and a bright midday sea. Street circuit.
  'med-island': {
    grade: { lift: [0, 0.004, 0.012], gain: [1.02, 1.01, 1.0], sat: 1.12, vig: 0.26 },
    ground: '#cbbf9f', groundSpread: 45, water: 0x1b7fb0,
    barrier: ['#f4f4f4', '#1f5fb4'], kerb: ['#1f5fb4', '#f4f4f4'], street: true,
    trees: { kind: 'umbrella', colors: [0x3f5a2a, 0x4a6630], count: 40 },
    backdrop: { kind: 'aegean', color: 0xa89a74 },
    landmarks: 'med-island',
    tint: { day: [0x1f7ee0, 0xc9e6f7], sunset: [0x2a3474, 0xffa060] },
  },

  // ---- Space circuits (circuits.js group 'space'): space: key into spacesky.js SPACE_SKY and space.js scenery;
  // aliens: the spectator species (aliens.js); tufts: false skips Earth grass tufts on the verges.
  'red-planet': {
    edgeGlow: { color: 0xf2f6ff, power: 1.0, width: 0.24 },   // white edges read against red ground
    space: 'red', aliens: 'dune-strider', tufts: false,
    grade: { lift: [0.02, 0.006, 0], gain: [1.07, 0.98, 0.88], sat: 1.06, bloom: 0.55 },
    ground: '#b5603a', groundSpread: 46, water: null,
    barrier: ['#e8e1d4', '#8a2f16'], kerb: ['#f0ede6', '#a8381c'],
    trees: { kind: 'round', colors: [0xffffff], count: 0 },
    backdrop: { kind: 'space' },
    tint: { day: [0xb98a64, 0xe2b48a], sunset: [0x2f3550, 0x8fa2bd] },
  },
  'ice-moon': {
    space: 'ice', aliens: 'frost-hob', tufts: false,
    grade: { lift: [0, 0.006, 0.02], gain: [0.96, 1.0, 1.06], sat: 1.0, bloom: 0.75 },
    ground: '#cfe0ee', groundSpread: 18, water: null,
    barrier: ['#1b3f7a', '#e8f2fa'], kerb: ['#2a7ad8', '#f4f8fc'],
    trees: { kind: 'round', colors: [0xffffff], count: 0 },
    backdrop: { kind: 'space' },
    tint: { day: [0x000000, 0x06080e], sunset: [0x000000, 0x0a0a14] },
  },
  'lava-world': {
    space: 'lava', aliens: 'magma-kin', tufts: false, floodlights: true,
    edgeGlow: { color: 0xdff4ff, power: 1.8 },   // cool white edges: nothing else on this planet is that colour
    grade: { lift: [0.015, 0.004, 0], gain: [1.08, 0.97, 0.9], sat: 1.12, bloom: 1.1 },
    ground: '#2a2624', groundSpread: 18, water: null,
    barrier: ['#ff6a1a', '#1a1a1c'], kerb: ['#ff7a1a', '#202022'],
    trees: { kind: 'round', colors: [0xffffff], count: 0 },
    backdrop: { kind: 'space' },
    tint: { day: [0x1a0604, 0x6e1e08], sunset: [0x14040a, 0x7a2208] },
  },
  'crystal-forest': {
    edgeGlow: { color: 0xe8fbff, power: 1.2, width: 0.24 },
    space: 'crystal', aliens: 'drift-bell', tufts: false,
    grade: { lift: [0.01, 0, 0.02], gain: [1.0, 0.98, 1.05], sat: 1.15, bloom: 0.95 },
    ground: '#3a5a5c', groundSpread: 30, water: null,
    barrier: ['#7a3ad0', '#e8e0f4'], kerb: ['#2ab8b0', '#f2eefa'],
    trees: { kind: 'round', colors: [0xffffff], count: 0 },
    backdrop: { kind: 'space' },
    tint: { day: [0x2c1660, 0x5fc4bc], sunset: [0x1c0e44, 0xd0709a] },
  },
  'orbital-station': {
    edgeGlow: { color: 0x9fe8ff, power: 1.6 },
    space: 'station', aliens: 'mixed', tufts: false, street: true, floodlights: true,
    grade: { lift: [0, 0.004, 0.015], gain: [0.98, 1.0, 1.05], sat: 1.05, bloom: 1.0, vig: 0.34 },
    ground: '#5a6068', groundSpread: 14, water: null,
    barrier: ['#20d0ff', '#1a1e26'], kerb: ['#ff3a8a', '#e8ecf2'],
    trees: { kind: 'round', colors: [0xffffff], count: 0 },
    backdrop: { kind: 'space' },
    tint: { day: [0x000000, 0x020308], sunset: [0x000000, 0x050510] },
  },
  asteroid: {
    edgeGlow: { color: 0xe4ecff, power: 1.7 },   // dark rock: the edges must glow
    space: 'asteroid', aliens: 'rock-skitter', tufts: false,
    grade: { lift: [0, 0, 0.01], gain: [1.0, 1.0, 1.02], sat: 0.95, bloom: 0.85, vig: 0.36 },
    ground: '#6e665c', groundSpread: 34, water: null,
    barrier: ['#ffb000', '#1e1e22'], kerb: ['#ffb000', '#1e1e22'],
    trees: { kind: 'round', colors: [0xffffff], count: 0 },
    backdrop: { kind: 'space' },
    tint: { day: [0x000000, 0x020204], sunset: [0x000000, 0x040306] },
  },
};
