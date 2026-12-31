// Synthesised engine note (no audio files): two oscillators through a low-pass filter,
// pitch follows RPM from a simple 8-speed gearbox model (TRUCK: a 10-speed diesel, 1,200-2,600 rpm).
export const GEARS = [0, 21, 32, 43, 54, 65, 76, 86, 95]; // top speed of each gear, m/s
export const TRUCK_GEARS = [0, 6, 10, 14, 18.5, 23, 27.5, 32, 36.5, 41, 45];

export function gearAndRpm(v, kind) {
  v = Math.abs(v);
  if (kind === 'truck') {   // TRUCK
    let g = 1;
    while (g < TRUCK_GEARS.length - 1 && v > TRUCK_GEARS[g]) g++;
    const lo = g === 1 ? 0 : TRUCK_GEARS[g - 1] * 0.85, hi = TRUCK_GEARS[g];
    return { gear: g, rpm: 1200 + 1400 * Math.max(0, Math.min(1, (v - lo) / (hi - lo))) };
  }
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
  update(rpm, throttle, running, kind) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const diesel = kind === 'truck';   // TRUCK: six cylinders at 1,200-2,600 rpm: a low, dark rumble
    const f = (rpm / 60) * (diesel ? 3 : 1.5);
    this.o1.frequency.setTargetAtTime(f, t, 0.03);
    this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.filter.frequency.setTargetAtTime(diesel ? 260 + throttle * 520 : 700 + throttle * 1800 + rpm * 0.08, t, 0.05);
    const vol = this.muted || !running ? 0 : (0.035 + throttle * 0.05) * (this.duck ?? 1);
    this.gain.gain.setTargetAtTime(vol, t, 0.05);
  }
  toggleMute() { this.muted = !this.muted; return this.muted; }
  // TRUCK: air-brake hiss (a short burst of filtered noise). Only when the sound is on (M).
  hiss(strength = 1) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * 0.5);
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const gn = ctx.createGain(), t = ctx.currentTime, peak = 0.05 * Math.max(0.2, Math.min(1, strength));
    gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(peak, t + 0.03); gn.gain.exponentialRampToValueAtTime(0.0005, t + 0.45);
    src.connect(hp); hp.connect(gn); gn.connect(ctx.destination);
    src.start(t); src.stop(t + 0.5);
  }
}
