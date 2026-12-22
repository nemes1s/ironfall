// Headless smoke test. Loads the game scripts with a fake canvas that throws on
// the inputs a browser rejects, then for every mission: checks that each objective
// can be reached from the landing zone, checks input, and plays a scripted battle.
// Also checks the mech lab and the mission payout.
// Run: node test/smoke.js [frames per mission] [mission number, default all]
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
  getContext: fakeContext, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
  focus() {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
  classList: { toggle() {} }, style: {}, width: 200, height: 100, hidden: false, innerHTML: '', dataset: {},
});

let now = 0, frames = [];

// A silent audio device that throws on values a real one rejects and ends sounds on time.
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
const elements = {}, storage = {};
const sandbox = {
  document: { getElementById: id => (elements[id] ??= fakeElement()), createElement: fakeElement },
  localStorage: { getItem: k => storage[k] ?? null, setItem: (k, v) => { storage[k] = String(v); } },
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  addEventListener() {}, requestAnimationFrame: fn => frames.push(fn), performance: { now: () => now },
  AudioContext: FakeAudioContext,
  console, Math, Map, Set, Array, Object, JSON, Uint8Array, Uint8ClampedArray, Float32Array, Int32Array, Proxy, Error, Number, String,
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const src of scripts) vm.runInContext(fs.readFileSync(path.join(root, src), 'utf8'), sandbox, { filename: src });
const run = code => vm.runInContext(code, sandbox);
const fail = (...msg) => { console.error('FAIL', ...msg); process.exit(1); };

function step(label) {
  now += 1000 / 60;
  FakeAudioContext.endFinished();
  const pending = frames;
  frames = [];
  try { pending.forEach(fn => fn(now)); }
  catch (e) { fail(label, e.stack.split('\n').slice(0, 4).join('\n')); }
  if (!frames.length) fail(label, 'game loop stopped');
}

// ---- Mech lab -------------------------------------------------------------------
run(`{
  campaign = newCampaign();
  campaign.credits = 100000;
  const before = upgradedStats('hare');
  buyUpgrade('hare', 'armor'); buyUpgrade('hare', 'weapons');
  const after = upgradedStats('hare');
  if (!(after.maxHp > before.maxHp && after.damage > before.damage)) throw new Error('upgrades did not change stats');
  for (let i = 0; i < 5; i++) buyUpgrade('hare', 'targeting');
  if (powerUsed('hare') > POWER_SUPPLY.hare) throw new Error('power supply exceeded');
  const credits = campaign.credits;
  sellUpgrade('hare', 'armor');
  if (campaign.credits !== credits + UPGRADES.armor.cost[0]) throw new Error('sell did not refund');
  campaign = newCampaign();
}`);
console.log('ok mech lab');

// ---- Options --------------------------------------------------------------------
run(`{
  if (option('showRange') !== true) throw new Error('range rings should default to on');
  let rings = 0;
  const original = drawRangeRings;
  drawRangeRings = () => { rings++; original(); };
  showBriefing();
  render();
  setOption('showRange', false);
  render();
  if (rings !== 1) throw new Error('range option not respected, drew ' + rings);
  if (JSON.parse(localStorage.getItem(OPTIONS_KEY)).showRange !== false) throw new Error('option not saved');
  setOption('showRange', true);
  drawRangeRings = original;
}`);
console.log('ok options');

// ---- Sound ----------------------------------------------------------------------
run(`SOUNDS.mg()`);
if (FakeAudioContext.started) fail('sound played before the first click');
run(`unlockAudio()`);
run(`{
  setOption('sound', false);
  SOUNDS.mg();
  if (soundsPlaying) throw new Error('sound played while switched off');
  setOption('sound', true);
  for (let i = 0; i < 100; i++) SOUNDS.mg();
  if (soundsPlaying !== MAX_SOUNDS) throw new Error('sound limit not kept: ' + soundsPlaying);
  const left = placeSound(screenToGround(camera.x, camera.y + viewH / 2)), far = placeSound({ x: 1e6, y: 0 });
  if (!(left.pan < -0.5) || far.volume !== 0) throw new Error('sounds are placed wrongly');
}`);
console.log('ok sound rules');

// ---- Enemy targeting ------------------------------------------------------------
run(`{
  showBriefing();
  const raider = units.find(u => u.type === 'raider'), [a, b] = playerUnits();
  units = [raider, a, b];
  const place = (u, dx) => { u.x = raider.x + dx; u.y = raider.y; u.hp = statsOf(u).maxHp; };
  // Runs the real AI long enough for one re-check; returns who it is after.
  const recheck = () => { raider.path = []; for (let i = 0; i < 150; i++) thinkEnemy(raider, statsOf(raider), 1 / 60); return raider.targetId; };

  raider.targetId = a.id; place(a, 300); place(b, 60);
  if (recheck() !== b.id) throw new Error('enemy ignored a much closer mech');
  raider.targetId = a.id; place(a, 120); place(b, 100);
  if (recheck() !== a.id) throw new Error('enemy flickers between near-equal targets');
  raider.targetId = a.id; place(a, 120); place(b, 150); raider.lastHitBy = b.id;
  raider.retargetTimer = 0; thinkEnemy(raider, statsOf(raider), 1 / 60);
  if (raider.targetId !== b.id) throw new Error('enemy ignored its attacker');
}`);
console.log('ok enemy targeting');

// ---- Every mission ------------------------------------------------------------------
const framesPerMission = +process.argv[2] || 9000;
const missionCount = run('MISSIONS.length');
const onlyMission = +process.argv[3] || 0;
for (let m = 0; m < missionCount; m++) {
  if (onlyMission && m !== onlyMission - 1) continue;
  run(`campaign.mission = ${m}; showBriefing();`);
  const name = run('currentMission().name');

  // Everything an objective needs, and every spawn, must be reachable from the landing zone.
  const unreachable = run(`{
    const from = playerUnits()[0], bad = [];
    const targets = units.filter(u => u.team !== PLAYER).map(u => [u.type + (u.tag ? '#' + u.tag : ''), u.x, u.y, statsOf(u).kind]);
    for (const o of objectives) if (o.type === 'reach') targets.push(['reach', (o.at[0] + 0.5) * TILE, (o.at[1] + 0.5) * TILE, 'spot']);
    for (const [label, x, y, kind] of targets) {
      const p = findPath(from.x, from.y, x, y), end = p[p.length - 1];
      // Structures are attacked from range, so getting within 4 tiles counts.
      const slack = kind === 'structure' ? 4 * TILE : 1.6 * TILE;
      if (!end || Math.hypot(end[0] - x, end[1] - y) > slack) bad.push(label + ' at tile ' + Math.floor(x / TILE) + ',' + Math.floor(y / TILE));
    }
    bad;
  }`);
  if (unreachable.length) fail(name, 'unreachable:', unreachable.join('; '));

  run(`phase = 'play'; overlay.hidden = true;`);
  if (m === 0) run(`{ // input: box select the whole screen, then order a move
    selected.clear();
    selectInBox({ startX: 0, startY: 0, x: viewW, y: viewH }, false);
    if (selected.size !== ROSTER.length) throw new Error('box select picked ' + selected.size);
    issueOrder({ clientX: viewW / 2 + 60, clientY: viewH / 2 - 40 });
    if (!playerUnits().some(u => u.order === 'move' && u.path.length)) throw new Error('move order gave no path');
  }`);

  // Blow up a barrel straight away to exercise chain explosions.
  run(`{ const b = units.find(u => u.type === 'barrel'); if (b) damage(b, 999, null); }`);

  for (let f = 0; f < framesPerMission && run('phase') === 'play'; f++) {
    if (f % 120 === 0) run(`{ // every 2 s, send the lance at the nearest enemy
      const me = playerUnits(), foes = units.filter(u => u.team === ENEMY);
      if (me.length && foes.length) {
        foes.sort((a, b) => distance(a, me[0]) - distance(b, me[0]));
        for (const u of me) { u.order = 'attack'; u.targetId = foes[0].id; u.repathTimer = 0; }
      }
    }`);
    step(`${name} frame ${f}`);
  }
  const result = run(`({ phase, kills, time: formatTime(missionTime), mechs: playerUnits().length, objectives: objectives.map(o => o.status).join(' ') })`);
  if (!result.kills) fail(name, 'no enemy destroyed', result);
  console.log('ok', name, result);
}

// Every sound must have ended, or the limit would slowly silence the game.
now += 10000;
FakeAudioContext.endFinished();
if (run('soundsPlaying') !== 0) fail('sounds never ended:', run('soundsPlaying'));
if (FakeAudioContext.started < 200) fail('battle was nearly silent:', FakeAudioContext.started);
console.log('ok battle sound,', FakeAudioContext.started, 'played');

// ---- Payout ----------------------------------------------------------------------
run(`{
  campaign = newCampaign();
  showBriefing();
  phase = 'play';
  salvage = 250;
  for (const o of objectives) if (o.primary) o.status = 'done';
  const before = campaign.credits;
  endMission(true);
  const minimum = MISSIONS[0].reward + 250;
  if (campaign.mission !== 1) throw new Error('campaign did not advance');
  if (campaign.credits - before < minimum) throw new Error('payout too small: ' + (campaign.credits - before));
  if (!JSON.parse(localStorage.getItem(SAVE_KEY)).mission) throw new Error('campaign not saved');
}`);
console.log('ok payout and save');
