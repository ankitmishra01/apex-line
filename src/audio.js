// Synthesised engine note (no audio files): two oscillators through a low-pass filter,
// pitch follows RPM from a simple 8-speed gearbox model.
export const GEARS = [0, 21, 32, 43, 54, 65, 76, 86, 95]; // top speed of each gear, m/s

export function gearAndRpm(v) {
  v = Math.abs(v);
  let g = 1;
  while (g < GEARS.length - 1 && v > GEARS[g]) g++;
  const lo = g === 1 ? 0 : GEARS[g - 1] * 0.8, hi = GEARS[g];
  const rpm = 4500 + 7500 * Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return { gear: g, rpm };
}

export class Engine {
  constructor() { this.ctx = null; this.muted = true; this.duck = 1; } // silent unless the player presses M; duck < 1 while the commentary speaks
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 1200;
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    this.o1.connect(this.filter); this.o2.connect(g2); g2.connect(this.filter);
    this.filter.connect(this.gain); this.gain.connect(ctx.destination);
    this.o1.start(); this.o2.start();
  }
  update(rpm, throttle, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = (rpm / 60) * 1.5;
    this.o1.frequency.setTargetAtTime(f, t, 0.03);
    this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.filter.frequency.setTargetAtTime(700 + throttle * 1800 + rpm * 0.08, t, 0.05);
    const vol = this.muted || !running ? 0 : (0.035 + throttle * 0.05) * (this.duck ?? 1);
    this.gain.gain.setTargetAtTime(vol, t, 0.05);
  }
  toggleMute() { this.muted = !this.muted; return this.muted; }
}
