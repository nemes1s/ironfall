// The battle HUD: a command panel (counters, map, order buttons), objectives, unit cells
// with a damage diagram, and the marks on the field. Layout and pixels in a real browser:
// test/browser/style-pixels.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { loadGame, root } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run("showBriefing(); phase = 'play'; overlay.hidden = true;");
  return g;
};
const press = (g, cmd) => g.dispatch('cmds', 'click', { target: { closest: () => ({ dataset: { cmd }, blur() {} }) } });

test('the command panel holds the map and a button per order; objectives sit apart', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const panel = html.slice(html.indexOf('id="mfd"'), html.indexOf('id="tasks"'));
  for (const id of ['status', 'minimap', 'data', 'cmds']) assert.match(panel, new RegExp(`id="${id}"`), id + ' not in the panel');
  assert.deepEqual([...panel.matchAll(/data-cmd="(\w+)"/g)].map(m => m[1]),
    ['all', 'stop', 'override', 'silent', 'cm', 'power', 'centre', 'zoomIn', 'zoomOut', 'pause']);
  assert.match(html, /id="tasks"[\s\S]*id="objective"/);
  assert.doesNotMatch(html, /id="top-bar"/);
});

test('order buttons do what their keys do', () => {
  const g = setup();
  const all = () => g.run('selected.size === playerUnits().length');
  g.run('selected = new Set()'); press(g, 'all'); assert.ok(all(), 'all');
  press(g, 'override'); assert.ok(g.run('playerUnits().every(u => u.heatOverride)'), 'override on');
  press(g, 'override'); assert.ok(g.run('playerUnits().every(u => !u.heatOverride)'), 'override off');
  press(g, 'silent'); assert.ok(g.run('playerUnits().every(u => u.silent)'), 'silent');
  g.run("for (const u of playerUnits()) { u.order = 'move'; u.path = [[u.x + 99, u.y]]; }");
  press(g, 'stop'); assert.ok(g.run('playerUnits().every(u => !u.order && !u.path.length)'), 'stop');
  const zoom = g.run('camera.zoom');
  press(g, 'zoomIn'); assert.ok(g.run('camera.zoom') > zoom, 'zoom in');
  press(g, 'zoomOut'); assert.ok(Math.abs(g.run('camera.zoom') - zoom) < 1e-9, 'zoom out');
  g.run('camera.x += 400'); const away = g.run('camera.x');
  press(g, 'centre'); assert.ok(g.run('camera.x') !== away, 'centre');
  press(g, 'pause'); assert.equal(g.run('phase'), 'paused');
});

test('order buttons do nothing outside a battle', () => {
  const g = loadGame();
  g.run('showBriefing(); selected = new Set()');
  for (const cmd of ['all', 'override', 'silent', 'pause']) press(g, cmd);
  assert.equal(g.run('selected.size'), 0);
  assert.equal(g.run('phase'), 'brief');
});

test('Space on a focused order button is left to the button', () => {
  const g = setup();
  g.dispatchWindow('keydown', { key: ' ', target: { closest: sel => (sel.includes('#cmds') ? {} : null) }, preventDefault() {} });
  assert.equal(g.run('phase'), 'play');
});

test('a number picks a mech, Shift and a number adds one', () => {
  const g = setup();
  // As a browser sends them: with Shift held the 2 key is '@' on a US keyboard, '"' on a German one.
  const press = (n, key, extra = {}) => g.dispatchWindow('keydown', { key, code: 'Digit' + n, shiftKey: false, target: {}, preventDefault() {}, ...extra });
  const picked = () => JSON.parse(g.run('JSON.stringify([1, 2, 3, 4].filter(n => selected.has(unitInSlot(n - 1).id)))'));
  const shift = { shiftKey: true };
  press(1, '1'); assert.deepEqual(picked(), [1]);
  press(2, '@', shift); assert.deepEqual(picked(), [1, 2]);
  press(1, '1'); press(3, '#', shift); press(4, '$', shift); assert.deepEqual(picked(), [1, 3, 4]);
  press(4, '4', { repeat: true }); assert.deepEqual(picked(), [1, 3, 4], 'Shift let go before the number drops the others');
  press(2, '2'); assert.deepEqual(picked(), [2], 'a number alone starts over');
  press(3, '"', shift); assert.deepEqual(picked(), [2, 3], 'another keyboard layout');
});

test('Space pauses and resumes; V finds the selection', () => {
  const g = setup();
  const key = (k, extra = {}) => {
    let stopped = false;
    g.dispatchWindow('keydown', { key: k, target: {}, preventDefault() { stopped = true; }, ...extra });
    return stopped;
  };
  const onResume = { target: { closest: sel => (sel.includes('#overlay button') ? {} : null) } }; // pausing focuses it
  key(' '); assert.equal(g.run('phase'), 'paused');
  assert.ok(key(' ', { ...onResume, repeat: true }), 'held Space reaches Resume, so letting go would press it');
  assert.equal(g.run('phase'), 'paused', 'holding Space flickers');
  assert.equal(key(' ', onResume), false); // a fresh press is the button's own, or both would act and cancel out
  assert.equal(g.run('phase'), 'paused');
  key(' '); assert.equal(g.run('phase'), 'play', 'with no button focused Space resumes');

  g.run("COMMANDS.all(); camera.x += 400");
  const away = g.run('camera.x');
  key('v'); assert.notEqual(g.run('camera.x'), away);

  g.run('showBriefing()');
  key(' '); assert.equal(g.run('phase'), 'brief');
});

test('a unit cell reads core health, heat and flags; a lost mech says so', () => {
  const g = setup();
  const read = code => g.run(`{ const u = playerUnits()[0]; ${code}; cardReadout(u); }`);
  const fresh = read('');
  assert.match(fresh, /<strong>100<\/strong><em>Core %<\/em>/);
  assert.match(fresh, /--h:0%/);
  assert.doesNotMatch(fresh, /OVR|SIL/);
  assert.match(fresh, /FLR 6/);
  const worn = read('u.hp = statsOf(u).maxHp * 0.18; u.body.modules.gunR.heat = HEAT.limit * 0.7; u.heatOverride = true; u.silent = true');
  assert.match(worn, /<strong>18<\/strong>/);
  assert.match(worn, /--h:70%/);
  assert.ok(worn.indexOf('OVR') >= 0 && worn.indexOf('SIL') > worn.indexOf('OVR'), worn);
  assert.match(g.run('cardReadout(undefined)'), /LOST/);
});

test('the data tab lists every part with its armor and every weapon with its state', () => {
  const g = setup();
  const html = g.run(`{
    const u = playerUnits().find(o => o.type === 'bulwark');
    u.body.parts.armL.hp = 0; u.body.parts.armL.state = 'destroyed';
    u.body.parts.legL.hp = u.body.parts.legL.max * 0.4;
    u.body.modules[Object.keys(BODIES.bulwark.modules).find(id => BODIES.bulwark.modules[id].role === 'weapon' && BODIES.bulwark.modules[id].part === 'armR')].hot = true;
    unitData(u);
  }`);
  for (const part of ['Torso', 'L arm', 'R arm', 'L leg', 'R leg']) assert.ok(html.includes(`<th>${part}</th>`), part);
  assert.match(html, /<th>L arm<\/th><td class="crit">OUT<\/td>/);
  assert.match(html, /<th>L leg<\/th><td class="warn">40%<\/td><td>\d+<\/td><td>\d+<\/td>/);
  assert.match(html, /<td class="warn">HOT<\/td>/);
});

test('on the field: our picked mech is named, the ordered target marked, hostiles never our colour', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = playerUnits()[0], foe = spawnUnit('raider', ENEMY, [u.x + 120, u.y]);
    selected = new Set([u.id]); u.order = 'attack'; u.targetId = foe.id;
    const texts = [], strokes = [], real = { fillText: ctx.fillText, stroke: ctx.stroke };
    ctx.fillText = t => texts.push([t, ctx.fillStyle]); ctx.stroke = () => strokes.push(ctx.strokeStyle);
    drawUnitMarks([u]); const ours = strokes.splice(0);
    drawUnitMarks([foe]); const theirs = strokes.splice(0);
    Object.assign(ctx, real);
    JSON.stringify({ texts, ours, theirs, name: UNIT_TYPES[u.type].name.toUpperCase(), PALETTE });
  }`));
  const said = got.texts.map(t => t[0]).join('|');
  assert.ok(said.includes(got.name), said);
  assert.ok(said.includes('TARGET'), said);
  assert.ok(got.ours.includes(got.PALETTE.key) && !got.ours.includes(got.PALETTE.alert), 'ours ' + got.ours);
  assert.ok(got.theirs.includes(got.PALETTE.alert) && got.theirs.includes(got.PALETTE.signal) && !got.theirs.includes(got.PALETTE.key), 'theirs ' + got.theirs);
});

test('on a phone the field is less busy: picked mechs are numbered, range rings for up to two mechs', () => {
  const marks = size => JSON.parse(loadGame(size).run(`{
    showBriefing(); phase = 'play'; overlay.hidden = true;
    const texts = [], real = { fillText: ctx.fillText, arc: ctx.arc };
    let arcs = 0;
    ctx.fillText = t => texts.push(t); ctx.arc = () => arcs++;
    const rings = ids => { selected = new Set(ids); arcs = 0; drawRangeRings(); return arcs; };
    const all = playerUnits().map(u => u.id), four = rings(all), two = rings(all.slice(0, 2)), one = rings(all.slice(0, 1));
    drawUnitMarks(playerUnits().slice(0, 1));
    Object.assign(ctx, real);
    JSON.stringify({ texts, four, two, one });
  }`));
  const desk = marks({}), phone = marks({ width: 390, height: 664 });
  assert.ok(desk.four > desk.one && desk.one > 0 && desk.texts[0].includes('HARE'), JSON.stringify(desk));
  assert.deepEqual(phone, { texts: ['1'], four: 0, two: desk.two, one: desk.one });
});

test('a tap on the objectives unfolds the list', () => {
  const g = setup();
  const toggled = [];
  g.elements.objective.classList.toggle = name => toggled.push(name);
  g.dispatch('objective', 'click', {});
  assert.deepEqual(toggled, ['unfolded']);
});

test('an unchanged objective list is not rewritten, so a tap on it is not lost', () => {
  const g = setup();
  g.run('updateHud()');
  const panel = g.elements.objective;
  let html = panel.innerHTML, writes = 0;
  Object.defineProperty(panel, 'innerHTML', { get: () => html, set: value => { writes++; html = value; } });
  g.run('updateHud(); updateHud()');
  assert.equal(writes, 0);
  g.run("objectives[0].status = 'done'; updateHud()");
  assert.equal(writes, 1);
});

test('the lab draws a diagram for every mech of the lance, outside any battle', () => {
  const g = loadGame();
  const drawn = g.run(`{
    const canvases = ROSTER.map(type => Object.assign(canvasOf(DOLL.w * 4, DOLL.h * 4), { dataset: { type } }));
    dialog.querySelectorAll = () => canvases; // the headless page finds none by itself
    spawnUnit('raider', ENEMY, [200, 200]); // left over from the last battle, locking nothing
    showLab();
    canvases.length;
  }`);
  assert.equal(drawn, 4);
});
