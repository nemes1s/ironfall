// Headless game loader. Runs the real scripts from index.html in a fresh VM with a
// fake DOM, canvas and audio device that throw on inputs a browser would reject.
//   const g = loadGame();             // fresh, isolated game
//   g.run('showBriefing()');          // evaluate in the game's global scope
//   g.step();                         // one animation frame (throws on errors)
//   g.dispatch('view', 'pointerdown', event) / g.dispatchWindow('keydown', event)
// `patch` rewrites sources before loading ({ 'js/game.js': src => src.replace(...) });
// mutation checks use it so real files are never edited. IRONFALL_PATCH=<module path>
// applies that module's patch to every load, to prove a test red with its fix reverted:
//   IRONFALL_PATCH=/tmp/revert.js node --test test/regressions.test.js
// A patch that leaves its file unchanged throws, so a stale revert cannot pass as red.
const fs = require('fs'), path = require('path'), vm = require('vm');

const root = path.join(__dirname, '..');
const scriptPaths = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
const compiled = new Map(); // path -> vm.Script, so many loads stay cheap

const envPatch = process.env.IRONFALL_PATCH ? require(path.resolve(process.env.IRONFALL_PATCH)) : null;

function script(src, patch) {
  if (patch?.[src]) {
    const original = fs.readFileSync(path.join(root, src), 'utf8'), patched = patch[src](original);
    if (patched === original) throw new Error(`patch for ${src} changed nothing`);
    return new vm.Script(patched, { filename: src });
  }
  if (!compiled.has(src)) compiled.set(src, new vm.Script(fs.readFileSync(path.join(root, src), 'utf8'), { filename: src }));
  return compiled.get(src);
}

// Any 2D-context call is a no-op, except bad geometry, which throws like a browser.
const fakeContext = () => new Proxy({}, {
  get(store, key) {
    if (key === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (key in store) return store[key];
    return (...args) => {
      if (key === 'arc' && args[2] < 0) throw new Error('arc: negative radius ' + args[2]);
      if (key === 'ellipse' && (args[2] < 0 || args[3] < 0)) throw new Error('ellipse: negative radius');
      if (args.some(v => typeof v === 'number' && !Number.isFinite(v))) throw new Error(`${String(key)}: non-finite argument`);
    };
  },
  set(store, key, value) { store[key] = value; return true; },
});

const finite = (...values) => { if (!values.every(Number.isFinite)) throw new Error('audio: non-finite value'); };
const audioParam = () => ({
  value: 0,
  setValueAtTime(v, t) { finite(v, t); },
  linearRampToValueAtTime(v, t) { finite(v, t); },
  exponentialRampToValueAtTime(v, t) { finite(v, t); if (v <= 0) throw new Error('audio: exponential ramp to ' + v); },
});
const audioNode = () => ({
  connect() {}, disconnect() {}, gain: audioParam(), pan: audioParam(), frequency: audioParam(), Q: audioParam(), delayTime: audioParam(),
  threshold: audioParam(), knee: audioParam(), ratio: audioParam(), attack: audioParam(),
});

// HUD panel boxes as style.css lays them out, so headless clicks and camera limits meet
// the same panels a player does. Keep in step with #mfd, #tasks, #lance, #cards.
function hudLayout(w, h) {
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
  const none = box(0, 0, 0, 0); // display: contents or none
  const narrow = w <= 700, short = !narrow && h <= 520; // the two compact @media layouts
  if (!narrow && !short) return {
    mfd: box(10, 10, 264, 313), status: box(10, 10, 264, 42), window: box(10, 58, 264, 168), cmds: box(10, 232, 264, 91),
    minimap: box(18, 65, 228, 114), tasks: box(w - 374, 10, 270, 110), 'options-button': box(w - 96, 10, 86, 44),
    lance: box(10, h - 176, 596, 18), cards: box(10, h - 154, 596, 144),
  };
  const top = { mfd: none, lance: none, window: box(w - 178, 62, 170, 90), minimap: box(w - 173, 67, 160, 80), 'options-button': box(w - 104, 8, 96, 44) };
  if (narrow) return { ...top, status: box(8, 8, w - 120, 42), tasks: box(8, 62, w - 194, 90), cmds: box(8, h - 99, w - 16, 91), cards: box(8, h - 271, w - 16, 166) };
  return { ...top, status: box(8, 8, 270, 42), tasks: box(286, 8, 240, 90), cmds: box(w - 286, h - 99, 278, 91), cards: box(8, h - 126, 396, 118) };
}

function loadGame({ patch, storage = {}, width = 1280, height = 800, console = globalThis.console } = {}) {
  if (envPatch) patch = { ...envPatch, ...patch };
  let now = 0, frames = [];

  // A silent audio device that ends sounds on time.
  class FakeAudioContext {
    static sources = [];
    static started = 0;
    state = 'running'; sampleRate = 8000; destination = {};
    get currentTime() { return now / 1000; }
    resume() {}
    createBuffer(channels, length) { const data = new Float32Array(length); return { getChannelData: () => data }; }
    createSource() {
      const source = { ...audioNode(), start: t => { finite(t); FakeAudioContext.started++; }, stop: t => { finite(t); FakeAudioContext.sources.push({ source, end: t }); } };
      return source;
    }
    createOscillator() { return this.createSource(); }
    createBufferSource() { return this.createSource(); }
    static endFinished() {
      const done = this.sources.filter(s => s.end <= now / 1000);
      this.sources = this.sources.filter(s => s.end > now / 1000);
      done.forEach(s => s.source.onended());
    }
  }
  for (const kind of ['Gain', 'StereoPanner', 'BiquadFilter', 'Delay', 'DynamicsCompressor']) FakeAudioContext.prototype['create' + kind] = audioNode;

  const layout = hudLayout(width, height);
  const fakeElement = id => {
    const el = {
      listeners: {},
      getContext: fakeContext, querySelectorAll: () => [], querySelector: () => null, matches: () => false,
      addEventListener(type, fn) { (el.listeners[type] ??= []).push(fn); },
      focus() {}, blur() {}, setPointerCapture() {},
      getBoundingClientRect: () => layout[id] ?? { left: 0, top: 0, width: el.width, height: el.height, right: el.width, bottom: el.height },
      classList: { toggle() {} }, style: {}, width: 200, height: 100, hidden: false, innerHTML: '', textContent: '', dataset: {},
    };
    return el;
  };
  const elements = {}, listeners = {};
  const sandbox = {
    document: { getElementById: id => (elements[id] ??= fakeElement(id)), createElement: () => fakeElement() },
    localStorage: {
      getItem: k => storage[k] ?? null,
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: k => { delete storage[k]; },
    },
    innerWidth: width, innerHeight: height, devicePixelRatio: 1,
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    requestAnimationFrame: fn => frames.push(fn), performance: { now: () => now },
    AudioContext: FakeAudioContext,
    console, Math, Map, Set, Array, Object, JSON, Uint8Array, Uint8ClampedArray, Float32Array, Int32Array, Proxy, Error, Number, String,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const src of scriptPaths) script(src, patch).runInContext(sandbox);

  const run = code => vm.runInContext(code, sandbox);
  return {
    sandbox, elements, listeners, storage, audio: FakeAudioContext, run,
    get now() { return now; },
    advance(ms) { now += ms; FakeAudioContext.endFinished(); },
    // One animation frame of `ms` milliseconds. Throws if the loop errors or stops.
    step(ms = 1000 / 60) {
      now += ms;
      FakeAudioContext.endFinished();
      const pending = frames;
      frames = [];
      pending.forEach(fn => fn(now));
      if (!frames.length) throw new Error('game loop stopped');
    },
    dispatch(id, type, event) { for (const fn of elements[id]?.listeners[type] ?? []) fn(event); },
    dispatchWindow(type, event) { for (const fn of listeners[type] ?? []) fn(event); },
  };
}

module.exports = { loadGame, scriptPaths, root };
