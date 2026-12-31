// Headless checks for the commentary UI (CommentaryUI in src/commentary.js) with stub
// document, localStorage, speechSynthesis and engine. Proves the booth never speaks while the
// game is muted or in captions-only / off mode, that stop/silence cancel and un-duck, that a late
// onend from a cancelled line cannot un-duck a newer one, and that a missing speechSynthesis
// or document does not crash anything. Run: node tests/commentary-ui.mjs
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// ---- stubs ----
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
function el(tag) {
  const cls = new Set();
  const e = {
    tag, id: '', textContent: '', innerHTML: '', children: [], attrs: {}, listeners: {},
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, on) => (on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c) },
    set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
    get className() { return [...cls].join(' '); },
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { this.children.push(c); if (c.id) byId.set(c.id, c); return c; },
    querySelector() { return sub; },
    addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
  };
  return e;
}
const sub = el('span');
const byId = new Map();
const docListeners = {};
const winListeners = {};
const installDom = () => {
  globalThis.document = {
    hidden: false,
    head: el('head'), body: el('body'),
    getElementById: (id) => byId.get(id) || null,
    createElement: (t) => el(t),
    addEventListener: (t, fn) => { (docListeners[t] ||= []).push(fn); },
  };
  globalThis.addEventListener = (t, fn) => { (winListeners[t] ||= []).push(fn); };
};
let spoken = [], cancels = 0;
class Utter { constructor(text) { this.text = text; } }
const installSynth = () => {
  globalThis.SpeechSynthesisUtterance = Utter;
  globalThis.speechSynthesis = {
    speaking: false, pending: false,
    speak(u) { spoken.push(u); },
    cancel() { cancels++; },
    getVoices: () => [{ name: 'A', lang: 'en-GB' }, { name: 'B', lang: 'en-US' }],
    addEventListener() {},
  };
};
installDom(); installSynth();

const { CommentaryUI, Commentary } = await import('../src/commentary.js');
const line = (text, speaker = 'lead', pri = 6) => ({ text, speaker, name: speaker === 'lead' ? 'Callum Reade' : 'Marisol Vey', pri, dur: 2 });
const engine = { muted: true, duck: 1 };

// default: captions only, and the default engine is muted (silent by default)
store.clear();
const ui = new CommentaryUI({ engine, commentary: new Commentary({ seed: 1 }) });
check(ui.mode === 'captions', `default mode is captions only (${ui.mode})`);
ui.show(line('Lights out!'));
check(document.getElementById('cmt')?.classList.contains('on'), 'the caption shows');
check(spoken.length === 0, 'captions only + muted: no speak()');
engine.muted = false;
ui.show(line('Sound on, captions only'));
check(spoken.length === 0, 'captions only + sound on: no speak()');

// voice mode but muted
engine.muted = true;
ui.setMode('voice');
check(store.get('apex-line-commentary') === 'voice', 'mode is saved in localStorage');
for (let k = 0; k < 5; k++) ui.show(line(`muted line ${k}`, k % 2 ? 'colour' : 'lead', 9));
check(spoken.length === 0, 'voice mode + engine.muted: no speak()');

// voice mode, sound on: speaks with two voices, ducks the engine
engine.muted = false;
ui.show(line('Now we can hear you'));
ui.show(line('And the analyst', 'colour', 8));
check(spoken.length === 2 && spoken[0].voice?.name !== spoken[1].voice?.name, `voice + sound on: speaks, two distinct voices (${spoken.map((u) => u.voice?.name)})`);
check(engine.duck < 1, `engine ducks while speaking (${engine.duck})`);

// a late onend from the older utterance must not un-duck the newer one
const [u1, u2] = spoken;
u1.onstart?.(); u2.onstart?.();
u1.onend?.();
check(engine.duck < 1 && ui.cur === u2, 'late onend from an older line does not un-duck the current one');
u2.onend?.();
check(engine.duck === 1 && !ui.cur, 'the current line ending un-ducks');

// stop / silence cancel, repeatedly
ui.show(line('About to be cut off', 'lead', 9));
const c0 = cancels;
ui.stop(); ui.stop(); ui.silence();
check(cancels >= c0 + 3 && engine.duck === 1 && !ui.cur, `stop()/silence() cancel speech and un-duck, safe to repeat (${cancels - c0} cancels)`);
check(!document.getElementById('cmt').classList.contains('on'), 'stop() clears the caption');

// mute while speaking cancels; pause cancels and clears the queue
ui.show(line('Mute me'));
const c1 = cancels; ui.onMute(true);
check(cancels > c1 && !ui.cur, 'muting cancels speech');
ui.commentary.queue = [{ bank: 'x' }];
ui.pause(true);
check(ui.commentary.queue.length === 0, 'pause clears the queued lines');

// hidden tab / pagehide cancel
ui.show(line('Hidden soon'));
const c2 = cancels;
document.hidden = true; docListeners.visibilitychange.forEach((f) => f());
check(cancels > c2 && !ui.cur, 'a hidden tab cancels speech');
document.hidden = false;
ui.show(line('Page going away'));
const c3 = cancels; winListeners.pagehide.forEach((f) => f());
check(cancels > c3, 'pagehide cancels speech');

// off mode: no speech, no captions, V reports off
ui.setMode('off');
const n0 = spoken.length;
ui.show(line('Should not be seen or heard', 'lead', 10));
check(spoken.length === n0 && !document.getElementById('cmt').classList.contains('on'), 'off mode: no speak(), no caption');
check(ui.toggleCaptions() === false && ui.toggleCaptions() === false, 'V in off mode reports captions off (never flashes "on")');
check(ui.commentary.enabled === false, 'off mode disables the booth');
ui.setMode('captions');
check(ui.toggleCaptions() === false && ui.toggleCaptions() === true, 'V toggles captions in captions mode');

// watchdog: an utterance whose end never arrives stops ducking after dur + 3 s
{
  const realST = globalThis.setTimeout; const timers = [];
  globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  ui.setMode('voice');
  ui.show(line('Never ends'));
  const wd = timers.filter((t) => t.ms === (2 + 3) * 1000);
  check(wd.length >= 1 && engine.duck < 1, 'a watchdog is armed for dur + 3 s');
  wd.forEach((t) => t.fn());
  check(engine.duck === 1 && !ui.cur, 'the watchdog un-ducks when onend never comes');
  globalThis.setTimeout = realST;
}

// no speechSynthesis at all: nothing crashes
delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance;
let ok = true;
try {
  const ui2 = new CommentaryUI({ engine: { muted: false, duck: 1 } });
  ui2.setMode('voice'); ui2.show(line('No synth here')); ui2.stop(); ui2.stop(); ui2.silence(); ui2.pause(true); ui2.onMute(true);
  ok = ui2.voiceOn() === false;
} catch (e) { ok = false; console.log(e); }
check(ok, 'no speechSynthesis: voice mode is a no-op, nothing throws');

// no document either (Node / worker): constructor and calls are safe
delete globalThis.document;
ok = true;
try { const ui3 = new CommentaryUI({ engine }); ui3.show(line('headless')); ui3.stop(); ui3.toggleCaptions(); } catch (e) { ok = false; console.log(e); }
check(ok, 'no document: nothing throws');

console.log(fails ? `\n${fails} check(s) failed` : '\nAll commentary UI checks passed');
process.exit(fails ? 1 : 0);
