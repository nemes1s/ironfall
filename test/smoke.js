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
  on: {}, addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }, getContext: fakeContext, querySelectorAll: () => [], querySelector: () => null,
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
const elements = {}, storage = {}, listeners = {};
const sandbox = {
  document: { getElementById: id => (elements[id] ??= fakeElement()), createElement: fakeElement },
  localStorage: { getItem: k => storage[k] ?? null, setItem: (k, v) => { storage[k] = String(v); } },
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  addEventListener: (type, fn) => (listeners[type] ??= []).push(fn), requestAnimationFrame: fn => frames.push(fn), performance: { now: () => now },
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
run(`{
  showBriefing();
  const mech = playerUnits()[0], foe = units.find(u => u.type === 'bunker');
  const lost = (u, level) => { setOption('difficulty', level); u.hp = 100; damage(u, 10, null); return 100 - u.hp; };
  if (option('difficulty') !== 'normal' || lost(mech, 'normal') !== 10 || lost(foe, 'normal') !== 10) throw new Error('normal changes damage');
  if (!(lost(mech, 'easy') < 10 && lost(foe, 'easy') > 10 && lost(mech, 'hard') > 10)) throw new Error('difficulty not applied');
  setOption('difficulty', 'normal');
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

// ---- Wall corners ---------------------------------------------------------------
// Spots where a route clips a corner once froze units for good (mission 2). Enemies must get past.
run(`{
  campaign.mission = 1; showBriefing();
  const [, bulwark, lancer, mortar] = playerUnits(), turret = units.find(u => u.type === 'turret' && Math.floor(u.x / TILE) === 54);
  const { x: tx, y: ty } = turret;
  for (const [mech, x, y] of [[bulwark, 1503.9542, 764.5593], [lancer, 1023.0909, 990.0999], [mortar, 1406.3122, 639.3375]]) {
    mech.x = x; mech.y = y; mech.team = ENEMY;
    for (let i = 0; i < 1800; i++) {
      if (i % 48 === 0) mech.path = findPath(mech.x, mech.y, tx, ty);
      followPath(mech, statsOf(mech), 1 / 30);
    }
    if (distance(mech, turret) > 3 * TILE) throw new Error('enemy stuck at a corner near ' + x + ',' + y);
  }
  campaign = newCampaign();
}`);
console.log('ok wall corners');

// ---- Buildings: walking into one, and calling for help -----------------------------
run(`{
  campaign.mission = 1; showBriefing();
  const turret = units.find(u => u.type === 'turret'), tank = units.find(u => u.type === 'tank'), mech = playerUnits()[3];
  const reset = (gap) => {
    units = [turret, tank, mech];
    turret.hp = 200; tank.targetId = -1; tank.path = []; tank.wanderTimer = 99; tank.stuckCheck = null;
    tank.x = turret.x - 60; tank.y = turret.y; mech.x = turret.x - gap; mech.y = turret.y;
  };
  reset(2000);
  tank.path = [[turret.x, turret.y]];
  for (let i = 0; i < 300; i++) update(1 / 60);
  if (tank.path.length) throw new Error('tank keeps pushing against a turret');

  reset(330); // beyond the tank's own sight
  damage(turret, 1, mech);
  if (tank.targetId !== mech.id) throw new Error('tank ignored an attack on a nearby turret');
  reset(900); // too far to chase
  damage(turret, 1, mech);
  if (tank.targetId !== -1 || !tank.path.length) throw new Error('tank did not investigate a distant attack');
  campaign = newCampaign();
}`);
console.log('ok buildings');

// ---- Footsteps: one sound per step, at any screen refresh rate ------------------------
now += 10000;
FakeAudioContext.endFinished(); // free the slots used by the sound checks above
run(`{
  const original = SOUNDS.footstep;
  for (const ground of [TERRAIN.GROUND, TERRAIN.SCRUB]) for (const hz of [60, 120]) for (const slot of [0, 1, 2, 3]) {
    showBriefing();
    const mech = playerUnits()[slot];
    units = [mech];
    terrain.fill(ground);
    mech.x = 200; mech.y = 700; mech.path = [[1800, 700]];
    let heard = 0;
    SOUNDS.footstep = () => heard++;
    for (let i = 0; i < hz; i++) update(1 / hz); // get up to speed
    heard = 0;
    const from = Math.floor(mech.gaitPhase / PI);
    for (let i = 0; i < 4 * hz; i++) update(1 / hz);
    const steps = Math.floor(mech.gaitPhase / PI) - from;
    if (!steps || heard !== steps) throw new Error(mech.type + ' took ' + steps + ' steps but ' + heard + ' sounded at ' + hz + ' Hz');
  }
  SOUNDS.footstep = original;

  // And the sound itself never skips: steps in quick succession, like a fast Hare's, all play.
  const before = soundsPlaying;
  SOUNDS.footstep(playerUnits()[0], 11); SOUNDS.footstep(playerUnits()[0], 11);
  if (soundsPlaying - before !== 2) throw new Error('footstep dropped');
  campaign = newCampaign();
}`);
console.log('ok footsteps');

// ---- Pause ----------------------------------------------------------------------
{
  let panelOpen = false;
  elements.options.matches = () => panelOpen;
  const press = (extra = {}) => listeners.keydown.forEach(fn => fn({ key: 'Escape', target: {}, preventDefault() {}, ...extra }));
  const expect = (phase, why) => { if (run('phase') !== phase) fail('pause:', why, 'but phase is', run('phase')); };
  run('showBriefing()');
  press(); expect('brief', 'Esc does nothing on the briefing');
  run(`phase = 'play'; overlay.hidden = true;`);
  press(); expect('paused', 'Esc pauses');
  const time = run('missionTime');
  for (let i = 0; i < 30; i++) step('paused');
  if (run('missionTime') !== time) fail('the battle kept running while paused');
  press({ repeat: true }); expect('paused', 'holding Esc does not flicker');
  press(); expect('play', 'Esc resumes');
  for (let i = 0; i < 30; i++) step('resumed');
  if (!(run('missionTime') > time)) fail('the battle did not resume');
  panelOpen = true; press(); expect('play', 'Esc only closes Options');
  panelOpen = false;
}
console.log('ok pause');

// ---- Touch ----------------------------------------------------------------------
{
  let time = 0;
  const send = (type, x, y, wait = 16, id = 1) => elements.view.on[type].forEach(fn => fn({
    pointerType: 'touch', pointerId: id, button: 0, clientX: x, clientY: y, timeStamp: time += wait, preventDefault() {},
  }));
  const tapAll = () => elements.cards.on.click.forEach(fn => fn({ target: { closest: s => s === '#select-all' } }));
  run(`showBriefing(); phase = 'play'; overlay.hidden = true; selected.clear();`);
  tapAll();
  if (run('selected.size') !== run('ROSTER.length')) fail('touch: All selected', run('selected.size'));

  run('camera.x = 0; camera.y = 300; clampCamera();');
  const from = run('({ ...camera })');
  send('pointerdown', 600, 400); send('pointermove', 550, 380); send('pointerdown', 100, 100, 16, 2);
  send('pointermove', 90, 90, 16, 2); send('pointerup', 90, 90, 16, 2); send('pointermove', 500, 360); send('pointerup', 500, 360);
  if (run('camera.x') - from.x !== 100 || run('camera.y') - from.y !== 40) fail('touch: drag did not pan the map', run('camera'), from);
  if (run('playerUnits().some(u => u.order)')) fail('touch: panning gave an order');
  if (run('selected.size') !== run('ROSTER.length')) fail('touch: panning changed the selection');

  tapAll(); // already all selected: finds them
  send('pointerdown', 660, 380); send('pointermove', 664, 383); send('pointerup', 664, 383);
  if (!run(`playerUnits().some(u => u.order === 'move')`)) fail('touch: a wobbly tap gave no order');

  run('selected.clear();');
  const still = run('camera.x');
  send('pointerdown', 0, 0); send('pointermove', 1280, 800, 500); send('pointerup', 1280, 800);
  if (run('selected.size') !== run('ROSTER.length') || run('camera.x') !== still) fail('touch: hold and drag did not box select');
  elements['pause-button'].on.click.forEach(fn => fn({}));
  if (run('phase') !== 'paused') fail('touch: the pause button did not pause');
  run('campaign = newCampaign();');
}
console.log('ok touch');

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
