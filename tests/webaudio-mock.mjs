// Minimal Web Audio stand-in for node tests: records node creation, connections and AudioParam
// automation (the last target is exposed as .value). No sound is rendered.
export class MockParam {
  constructor(v = 0) { this.value = v; this.events = []; }
  _ev(type, v, t, x) { if (!Number.isFinite(v)) throw new Error(`non-finite ${type} value ${v}`); this.events.push({ type, v, t, x }); this.value = v; if (this.events.length > 64) this.events.shift(); }
  setValueAtTime(v, t) { this._ev('set', v, t); return this; }
  setTargetAtTime(v, t, tau) { if (!(tau > 0)) throw new Error('tau must be > 0'); this._ev('target', v, t, tau); return this; }
  linearRampToValueAtTime(v, t) { this._ev('lin', v, t); return this; }
  exponentialRampToValueAtTime(v, t) { if (!(v > 0)) throw new Error('exponential ramp to <= 0'); this._ev('exp', v, t); return this; }
  cancelScheduledValues() { return this; }
}
class MockNode {
  constructor(ctx, type) { this.ctx = ctx; this.type0 = type; this.outs = []; ctx.created.push(this); ctx.byType[type] = (ctx.byType[type] || 0) + 1; }
  connect(d) { this.outs.push(d); return d; }
  disconnect() { this.outs = []; }
}
export class MockAudioContext {
  static instances = 0;
  constructor() {
    MockAudioContext.instances++;
    this.created = []; this.byType = {}; this.sampleRate = 8000; this.currentTime = 0; this.state = 'suspended';
    this.resumes = 0; this.suspends = 0;
    this.destination = new MockNode(this, 'destination');
  }
  resume() { this.resumes++; this.state = 'running'; return Promise.resolve(); }
  suspend() { this.suspends++; this.state = 'suspended'; return Promise.resolve(); }
  _n(type, params = {}) { const n = new MockNode(this, type); for (const [k, v] of Object.entries(params)) n[k] = new MockParam(v); return n; }
  createGain() { return this._n('gain', { gain: 1 }); }
  createOscillator() { const n = this._n('osc', { frequency: 440, detune: 0 }); n.start = () => {}; n.stop = () => {}; n.setPeriodicWave = (w) => (n.wave = w); return n; }
  createBiquadFilter() { return this._n('biquad', { frequency: 350, Q: 1, gain: 0 }); }
  createBufferSource() { const n = this._n('buffersrc', { playbackRate: 1 }); n.start = (t, off, dur) => { n.started = { t, off, dur }; }; n.stop = () => {}; return n; }
  createWaveShaper() { return this._n('shaper'); }
  createDynamicsCompressor() { return this._n('comp', { threshold: -24, ratio: 12, attack: 0.003, release: 0.25, knee: 30 }); }
  createConvolver() { return this._n('convolver'); }
  createDelay() { return this._n('delay', { delayTime: 0 }); }
  createStereoPanner() { return this._n('panner', { pan: 0 }); }
  createAnalyser() { return this._n('analyser'); }
  createPeriodicWave(real, imag) { return { real, imag }; }
  createBuffer(ch, n, sr) { const data = [...Array(ch)].map(() => new Float32Array(n)); return { numberOfChannels: ch, length: n, sampleRate: sr, getChannelData: (i) => data[i] }; }
  get persistent() { return this.created.length; }
}
