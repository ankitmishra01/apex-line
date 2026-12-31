// Ghost car: records the player's pose every lap at a fixed rate, keeps the best lap per circuit + vehicle +
// rules in localStorage (quantised, delta-coded varints, base64), and plays it back as a see-through copy of
// the vehicle that restarts each time the player crosses the line. The ghost is only a mesh: it is never in
// the cars list, so physics, AI, items and guns never see it.
//
// Pure parts (Recorder, encode/decode, sample, timeAt, store) run in node too: see tests/championship.mjs.

export const GHOST_HZ = 20;
export const GHOST_PREFIX = 'apex-line-ghost:';
export const GHOST_BUDGET = 200 * 1024;      // all stored ghosts together (characters in localStorage)

// Channels: [field, scale, order]. order 2 = second differences (positions, heading, distance, speed: smooth,
// so almost every value fits one byte); order 1 = first differences.
const CAR_CH = [['t', 1000, 2], ['x', 20, 2], ['z', 20, 2], ['h', 1000, 2], ['s', 10, 2], ['v', 10, 2], ['airY', 100, 1], ['steer', 300, 1], ['brake', 10, 1]];
const BIKE_CH = [...CAR_CH, ['lean', 100, 1], ['wheelie', 50, 1], ['stoppie', 50, 1], ['tuck', 50, 1]];
const TRUCK_CH = [...CAR_CH, ['roll', 1000, 1], ['pitch', 1000, 1]];   // race trucks: body roll / pitch
export const channelsFor = (kind) => (kind === 'bike' ? BIKE_CH : kind === 'truck' ? TRUCK_CH : CAR_CH);

export const ghostKey = (circuit, vehicle, rules) => `${GHOST_PREFIX}${circuit}:${vehicle}:${rules}`;

// ---------- recording ----------
export class Recorder {
  constructor(kind = 'car', trackLength = 1e9, hz = GHOST_HZ) {
    this.kind = kind; this.L = trackLength; this.hz = hz;
    this.ch = channelsFor(kind);
    this.reset();
  }
  reset() { this.frames = []; this._h = null; this._s = null; }
  // elapsed: seconds since this lap started. Records a frame whenever elapsed reaches the next 1/hz tick.
  push(elapsed, c) {
    if (elapsed + 1e-6 < this.frames.length / this.hz) return false;
    if (this.frames.length > this.hz * 600) return false;          // 10-minute cap
    let h = c.h || 0;
    if (this._h !== null) { while (h - this._h > Math.PI) h -= 2 * Math.PI; while (h - this._h < -Math.PI) h += 2 * Math.PI; }
    this._h = h;
    let s = c.s || 0;
    if (this._s === null) { if (s > this.L / 2) s -= this.L; }
    else { while (s - this._s < -this.L / 2) s += this.L; while (s - this._s > this.L / 2) s -= this.L; }
    this._s = s;
    const f = { t: elapsed, h, s, brake: c.input?.brake > 0.1 ? 1 : 0 };
    for (const [k] of this.ch) if (!(k in f)) f[k] = +c[k] || 0;
    this.frames.push(f);
    return true;
  }
  // a finished lap -> ghost object
  finish(lapTime, meta = {}) {
    return { v: 1, hz: this.hz, kind: this.kind, time: lapTime, frames: this.frames.slice(), ...meta };
  }
}

// ---------- encode / decode ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toB64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (b === undefined ? '=' : B64[(n >> 6) & 63]) + (c === undefined ? '=' : B64[n & 63]);
  }
  return out;
}
function fromB64(str) {
  const clean = str.replace(/=+$/, '');
  const out = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    out.push((n >> 16) & 255);
    if (i + 2 < clean.length) out.push((n >> 8) & 255);
    if (i + 3 < clean.length) out.push(n & 255);
  }
  return out;
}
function putU(out, z) {                 // unsigned varint
  while (z >= 128) { out.push((z % 128) | 128); z = Math.floor(z / 128); }
  out.push(z);
}
// Values as zigzag varints shifted by one; a run of zeros is a 0 followed by the run length - 1.
function putAll(out, vals) {
  for (let i = 0; i < vals.length;) {
    if (vals[i] === 0) {
      let j = i; while (j < vals.length && vals[j] === 0) j++;
      out.push(0); putU(out, j - i - 1); i = j;
    } else { const v = vals[i++]; putU(out, (v > 0 ? v * 2 : -v * 2 - 1) + 1); }
  }
}

export function encodeGhost(g) {
  const ch = channelsFor(g.kind), n = g.frames.length, out = [];
  for (const [k, scale, order] of ch) {
    let p1 = 0, d1 = 0;
    const vals = [];
    for (let i = 0; i < n; i++) {
      const q = Math.round((g.frames[i][k] || 0) * scale);
      const d = q - p1;
      vals.push(order === 2 ? d - d1 : d);
      p1 = q; d1 = d;
    }
    putAll(out, vals);
  }
  return JSON.stringify({ v: 3, hz: g.hz, kind: g.kind, time: +g.time.toFixed(3), n, at: g.at || 0, d: toB64(out) });
}

export function decodeGhost(str) {
  const o = typeof str === 'string' ? JSON.parse(str) : str;
  if (!o || o.v !== 3 || !o.n || typeof o.d !== 'string') throw new Error('bad ghost');
  const ch = channelsFor(o.kind), bytes = fromB64(o.d), frames = [];
  for (let i = 0; i < o.n; i++) frames.push({});
  let p = 0;
  const getU = () => {
    let z = 0, mul = 1, b;
    do { b = bytes[p++]; if (b === undefined) throw new Error('short ghost'); z += (b & 127) * mul; mul *= 128; } while (b & 128);
    return z;
  };
  let zeros = 0;
  const getVar = () => {
    if (zeros > 0) { zeros--; return 0; }
    const z = getU();
    if (z === 0) { zeros = getU(); return 0; }
    return (z - 1) % 2 ? -z / 2 : (z - 1) / 2;
  };
  for (const [k, scale, order] of ch) {
    let q = 0, d = 0;
    zeros = 0;
    for (let i = 0; i < o.n; i++) {
      const r = getVar();
      if (order === 2) { d += r; q += d; } else q += r;
      frames[i][k] = q / scale;
    }
  }
  return prepare({ v: 1, hz: o.hz, kind: o.kind, time: o.time, at: o.at, frames });
}

// monotonic distance table for the live delta
// monotonic distance and time tables (frame times are the real elapsed times, not i / hz)
function prepare(g) {
  let m = -Infinity, tm = -Infinity;
  g.sMono = g.frames.map((f) => (m = Math.max(m, f.s)));
  g.tMono = g.frames.map((f, i) => (tm = Math.max(tm, f.t ?? i / g.hz)));
  return g;
}
function bracket(A, x) {        // largest lo with A[lo] <= x (A ascending, A[0] <= x)
  let lo = 0, hi = A.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (A[m] <= x) lo = m; else hi = m; }
  return lo;
}

// ---------- playback ----------
const lerp = (a, b, k) => a + (b - a) * k;
// Pose at lap time t (seconds), interpolated between frames; null past the end of the lap.
export function sampleGhost(g, t, into = {}) {
  const n = g.frames.length;
  const Tm = g.tMono || prepare(g).tMono;
  if (!n || t < 0 || t > Tm[n - 1] + 0.25) return null;
  const i = t <= Tm[0] ? 0 : bracket(Tm, t), j = Math.min(n - 1, i + 1);
  const span = Tm[j] - Tm[i], k = span > 1e-6 ? Math.min(1, Math.max(0, (t - Tm[i]) / span)) : 0;
  const a = g.frames[i], b = g.frames[j];
  for (const [key] of channelsFor(g.kind)) into[key] = lerp(a[key], b[key], k);
  into.input = { brake: into.brake > 0.5 ? 1 : 0, throttle: 0 };
  into.wheelRot = into.s / 0.33;
  into.fallen = 0; into.damage = 0; into.wingDamage = 0; into.laps = 0;
  return into;
}

// Ghost time at lap distance s (metres since the line), or NaN when out of range.
export function ghostTimeAt(g, s) {
  const S = g.sMono || prepare(g).sMono, n = S.length;
  if (n < 2 || s < S[0] || s > S[n - 1]) return NaN;
  const lo = bracket(S, s), hi = Math.min(n - 1, lo + 1), Tm = g.tMono;
  const span = S[hi] - S[lo];
  return Tm[lo] + (span > 1e-6 ? (s - S[lo]) / span : 0) * (Tm[hi] - Tm[lo]);
}

// ---------- storage (localStorage or any {getItem,setItem,removeItem,key,length}) ----------
function ghostKeys(st) {
  const ks = [];
  for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(GHOST_PREFIX)) ks.push(k); }
  return ks;
}
export function loadGhost(st, key) {
  try { const s = st.getItem(key); return s ? decodeGhost(s) : null; } catch { return null; }
}
// Saves if it beats the stored ghost. Keeps all ghosts under the budget by dropping the oldest ones, and
// retries once more on a quota error. Returns { saved, bytes } (bytes = this ghost's stored size).
export function saveGhostIfBest(st, key, g, budget = GHOST_BUDGET) {
  try {
    const old = loadGhost(st, key);
    if (old && old.time <= g.time) return { saved: false, bytes: 0 };
    const str = encodeGhost({ ...g, at: Date.now() });
    if (str.length > budget) return { saved: false, bytes: str.length };
    const others = ghostKeys(st).filter((k) => k !== key).map((k) => {
      const s = st.getItem(k) || '';
      let at = 0; try { at = JSON.parse(s).at || 0; } catch {}
      return { k, len: s.length, at };
    }).sort((a, b) => a.at - b.at);
    let total = str.length + others.reduce((a, o) => a + o.len, 0);
    while (total > budget && others.length) { const o = others.shift(); st.removeItem(o.k); total -= o.len; }
    for (let tries = 0; ; tries++) {
      try { st.setItem(key, str); return { saved: true, bytes: str.length }; } catch (e) {
        if (!others.length || tries > 20) return { saved: false, bytes: str.length, error: String(e?.name || e) };
        st.removeItem(others.shift().k);
      }
    }
  } catch (e) { return { saved: false, bytes: 0, error: String(e?.name || e) }; }
}
export function ghostBytes(st) {
  let n = 0;
  for (const k of ghostKeys(st)) n += (st.getItem(k) || '').length + k.length;
  return n;
}

// ---------- mesh ----------
// Turns a car or bike mesh into a see-through, unlit copy: no shadows, no depth writes, drawn last.
export function ghostify(THREE, mesh, opacity = 0.34) {
  const made = new Map();
  const conv = (m) => {
    if (!m) return m;
    if (made.has(m)) return made.get(m);
    const g = new THREE.MeshBasicMaterial({
      color: m.color ? m.color.clone().lerp(new THREE.Color(0xbfe6ff), 0.35) : 0xbfe6ff,
      map: m.map || null, vertexColors: !!m.vertexColors, side: m.side ?? THREE.FrontSide,
      transparent: true, opacity: opacity * (m.transparent ? Math.min(1, m.opacity ?? 1) : 1), depthWrite: false, fog: true,
    });
    made.set(m, g);
    return g;
  };
  mesh.traverse((o) => {
    o.castShadow = false; o.receiveShadow = false;
    if (o.material) o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    o.renderOrder = 10;
    o.userData.ghost = true;
  });
  // no motion-blur wheel discs on the ghost (their visibility is toggled every frame, so swap in a hidden material)
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const hide = (o) => o?.traverse((x) => { if (x.material) x.material = hidden; });
  const d = mesh.userData;
  for (const w of d.wheels || []) hide(w.blur);
  for (const w of [d.rearSpin, d.frontSpin]) for (const b of w?.userData?.blurs || []) hide(b);
  d.isGhost = true;
  d.ghostMats = [...made.values(), hidden];     // owned by the ghost: dispose these (geometry is shared)
  return mesh;
}
