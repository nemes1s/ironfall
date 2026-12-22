// Headless smoke test: loads the game scripts with a fake canvas that throws on
// the inputs a browser rejects, then plays a scripted battle.
// Run: node test/smoke.js [frames]
const fs = require('fs'), path = require('path'), vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);

// Any 2D-context call is a no-op, except bad geometry, which throws like a browser.
const fakeContext = () => new Proxy({}, {
  get(store, key) {
    if (key === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    if (key in store) return store[key];
    return (...args) => {
      if (key === 'arc' && args[2] < 0) throw new Error('arc: negative radius ' + args[2]);
      if (key === 'ellipse' && (args[2] < 0 || args[3] < 0)) throw new Error('ellipse: negative radius');
      if (args.some(v => typeof v === 'number' && !Number.isFinite(v))) throw new Error(`${String(key)}: non-finite argument`);
    };
  },
  set(store, key, value) { store[key] = value; return true; },
});
const fakeElement = () => ({
  getContext: fakeContext, addEventListener() {}, querySelectorAll: () => [], focus() {}, setPointerCapture() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
  classList: { toggle() {} }, style: {}, width: 200, height: 100, hidden: false, innerHTML: '',
});

let now = 0, frames = [];
const elements = {};
const sandbox = {
  document: { getElementById: id => (elements[id] ??= fakeElement()), createElement: fakeElement },
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  addEventListener() {}, setTimeout: (fn, ms) => fn(),
  requestAnimationFrame: fn => frames.push(fn),
  performance: { now: () => now },
  console, Math, Map, Set, Array, Uint8Array, Uint8ClampedArray, Float32Array, Int32Array, Proxy, Error, Number, String,
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const src of scripts) vm.runInContext(fs.readFileSync(path.join(root, src), 'utf8'), sandbox, { filename: src });

const run = code => vm.runInContext(code, sandbox);
run("phase = 'play'");

// Input: a drag box over the whole screen selects the lance; a click orders a move.
run(`{
  selected.clear();
  selectInBox({ startX: 0, startY: 0, x: viewW, y: viewH }, false);
  if (selected.size !== ROSTER.length) throw new Error('box select picked ' + selected.size + ' units');
  issueOrder({ clientX: viewW / 2 + 60, clientY: viewH / 2 - 40 });
  if (!playerUnits().some(u => u.order === 'move' && u.path.length)) throw new Error('move order gave no path');
}`);

const total = +process.argv[2] || 20000;
let killsSeen = 0;
for (let f = 0; f < total; f++) {
  now += 1000 / 60;
  // Every 2 s, send the whole lance at the nearest enemy.
  if (f % 120 === 0) run(`{
    const me = playerUnits(), foes = units.filter(u => u.team === ENEMY);
    if (me.length && foes.length) {
      foes.sort((a, b) => distance(a, me[0]) - distance(b, me[0]));
      for (const u of me) { u.order = 'attack'; u.targetId = foes[0].id; u.repathTimer = 0; }
    }
  }`);
  const pending = frames;
  frames = [];
  try { pending.forEach(fn => fn(now)); }
  catch (e) { console.error(`FAIL at frame ${f}:`, e.stack.split('\n').slice(0, 4).join('\n')); process.exit(1); }
  if (!frames.length) { console.error(`FAIL: game loop stopped at frame ${f}`); process.exit(1); }
  killsSeen = run('kills');
  if (run('phase') === 'over') break;
}
const summary = run('({ mine: playerUnits().length, enemies: units.filter(u => u.team === ENEMY).length, phase, time: formatTime(missionTime) })');
if (!killsSeen) { console.error('FAIL: no enemy destroyed', summary); process.exit(1); }
console.log('ok', { kills: killsSeen, ...summary });
