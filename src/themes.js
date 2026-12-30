// Look of each region: ground, barriers, vegetation, backdrop and water.
export const THEMES = {
  alpine: {
    ground: '#3f7a2c', groundSpread: 70, water: 0x2f6f8f,
    barrier: ['#1f4fa3', '#f2f4f7'], kerb: ['#d8202a', '#f4f4f4'],
    trees: { kind: 'pine', colors: [0x2f6b2a, 0x285e25, 0x3a7a30], count: 520 },
    backdrop: { kind: 'mountains', color: 0x6d7a88, snow: true },
    tint: { day: [0x3d8fe0, 0xbad9f2], sunset: [0x2b3f7c, 0xf2a06a] },
  },
  'desert-night': {
    ground: '#c9a46a', groundSpread: 50, water: null,
    barrier: ['#c8102e', '#f2f2f2'], kerb: ['#e63946', '#f4f4f4'],
    trees: { kind: 'palm', colors: [0x4f7d2d, 0x5d8a34], count: 140 },
    backdrop: { kind: 'dunes', color: 0xd4ab70 },
    floodlights: true,
    tint: { day: [0x4a90d9, 0xe9d7b5], sunset: [0x3a2d6b, 0xff9a4d] },
  },
  'harbour-city': {
    ground: '#6b6e73', groundSpread: 40, water: 0x23506e,
    barrier: ['#e8e8e8', '#2c66c8'], kerb: ['#d8202a', '#f4f4f4'], street: true,
    trees: { kind: 'round', colors: [0x3d7a35, 0x2f6b2a], count: 90 },
    backdrop: { kind: 'skyline' },
    floodlights: true,
    tint: { day: [0x5b9be0, 0xd6e3ef], sunset: [0x232a5c, 0xff8a5c] },
  },
  'tropical-coast': {
    ground: '#4f9a35', groundSpread: 60, water: 0x1d8fb0,
    barrier: ['#ffcc00', '#1b8a3a'], kerb: ['#1b8a3a', '#f4f4f4'],
    trees: { kind: 'palm', colors: [0x3f8f2f, 0x4fa03a], count: 420 },
    backdrop: { kind: 'hills', color: 0x3c7a3a },
    tint: { day: [0x2f8fe8, 0xc5e8f7], sunset: [0x30347a, 0xffa36b] },
  },
  'autumn-forest': {
    ground: '#557a2f', groundSpread: 70, water: null,
    barrier: ['#9b2226', '#f2f2f2'], kerb: ['#ca6702', '#f4f4f4'],
    trees: { kind: 'round', colors: [0xd9531e, 0xe8a317, 0xb5261e, 0xc4702a, 0x6b8f2f], count: 560 },
    backdrop: { kind: 'hills', color: 0x7b6a3a },
    tint: { day: [0x4f8fd6, 0xd7e3ee], sunset: [0x34306e, 0xf59a5b] },
  },
  outback: {
    ground: '#b4603a', groundSpread: 60, water: null,
    barrier: ['#f2f2f2', '#2b2b2b'], kerb: ['#d8202a', '#f4f4f4'],
    trees: { kind: 'eucalypt', colors: [0x7b8f4a, 0x6b7f3e], count: 220 },
    backdrop: { kind: 'mesas', color: 0x9a4a2a },
    tint: { day: [0x3b86d8, 0xe6d2b8], sunset: [0x3a2f6a, 0xff9152] },
  },
};
