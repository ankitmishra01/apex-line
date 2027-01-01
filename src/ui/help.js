// Controls help, shared by the first-race coach card (during the start lights) and the pause screen.
// Keyboard and touch have their own lists; Arcade adds the guns and items.

const K = (...keys) => keys.map((k) => `<kbd>${k}</kbd>`).join('');

export function controlsList({ touch = false, arcade = false, full = false } = {}) {
  if (touch) {
    const rows = [
      ['<kbd class="wide">Drag</kbd>', 'Left half of the screen: steer'],
      ['<kbd class="wide go">GAS</kbd><kbd class="wide stop">BRAKE</kbd>', 'Right side: hold. Hold Brake when stopped to reverse'],
    ];
    if (arcade) rows.push(['<kbd class="wide">FIRE</kbd><kbd class="wide">ITEM</kbd>', 'Guns and the item from a glowing drone']);
    if (arcade && full) rows.push(['<kbd class="wide go">GAS</kbd>', 'After the fifth light: Launch Boost. Hold a slide to charge a boost; amber cells add ammo and speed']);
    if (full) rows.push(['<kbd class="wide">CAM</kbd><kbd class="wide">RESET</kbd><kbd>II</kbd>', 'Camera, back to the track, pause']);
    return rows;
  }
  const rows = [
    [K('↑', 'W'), 'Throttle'],
    [K('↓', 'S'), 'Brake; hold when stopped to reverse'],
    [K('←', '→'), 'Steer (A and D too)'],
  ];
  if (arcade) rows.push([K('F') + K('X'), 'Fire your guns, use your item']);
  if (arcade && full) rows.push([K('↑'), 'Arcade: throttle after the fifth light for a Launch Boost; hold a slide to charge a boost; amber Charge Cells add ammo and speed']);
  if (full) {
    rows.push([K('B'), 'Box this lap for repairs (again to change the plan)']);
    rows.push([K('C') + K('R'), 'Camera, back onto the track']);
    rows.push([K('M') + K('V'), 'Sound, commentary captions']);
  }
  rows.push([K('P'), full ? 'Pause (Esc too)' : 'Pause and see every control']);
  return rows;
}

export const controlsHtml = (opts = {}) =>
  `<dl class="keys${opts.touch ? ' touch' : ''}">${controlsList(opts).map(([k, d]) => `<div><dt>${k}</dt><dd>${d}</dd></div>`).join('')}</dl>`;
