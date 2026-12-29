// The training tour (js/tour.js): offered on a first visit, optional, played with a player's own
// clicks and keys, and never touching a save.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { Driver, parseButtons } = require('../playtest/driver');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));
const press = (g, action) => {
  const button = parseButtons(g.run('dialog.innerHTML')).find(b => b.action === action);
  assert.ok(button, `no ${action} button on: ${g.run('dialog.innerHTML').replace(/<[^>]+>/g, ' ').slice(0, 200)}`);
  new Driver(g, { rng: () => 0.5 }).press(button);
};
const panel = (g, tour) => g.dispatch('tour', 'click', { target: { closest: () => ({ dataset: { tour }, blur() {} }) } });
const lesson = g => g.run('currentLesson()?.lesson ?? null');
const begin = options => { const g = loadGame(options); press(g, 'tour'); return g; };
const until = (g, what, done, seconds = 60) => {
  for (let i = 0; i < seconds * 30; i++) { if (done()) return; g.step(1000 / 30); }
  assert.fail(`${what}: still on "${lesson(g)}" after ${seconds} s`);
};

test('the first visit hints at the tour; later ones only offer it', () => {
  const g = loadGame();
  const first = g.run('dialog.innerHTML');
  assert.match(first, /tour-hint/);
  assert.equal(first.match(/data-action="([^"]+)"[^>]*data-focus/)[1], 'tour');
  press(g, 'tour-dismiss');
  assert.doesNotMatch(g.run('dialog.innerHTML'), /tour-hint/);
  assert.match(g.run('dialog.innerHTML'), /data-action="tour"/);
  assert.equal(g.run('dialog.innerHTML').match(/data-action="([^"]+)"[^>]*data-focus/)[1], 'campaign');
  assert.doesNotMatch(loadGame({ storage: g.storage }).run('dialog.innerHTML'), /tour-hint/, 'hint came back');

  // Someone who already plays is no newcomer, though they have never seen the tour.
  const old = loadGame();
  old.run('enterCampaign(); saveCampaign()');
  const back = loadGame({ storage: old.storage }).run('dialog.innerHTML');
  assert.doesNotMatch(back, /tour-hint/);
  assert.match(back, /data-action="tour"/);
});

test('the tour covers every mechanic, in words for mouse and for touch', () => {
  const g = loadGame();
  const rows = json(g, 'TOUR.objectives');
  for (const kind of ['select', 'move', 'attack', 'range', 'sight', 'power', 'heat', 'damage']) assert.ok(rows.some(o => o.lesson === kind), 'no lesson on ' + kind);
  for (const o of rows) {
    assert.ok(o.primary && o.text && o.mouse && o.touch && o.tip, o.lesson + ' is missing words');
    assert.equal(g.run(`!!LESSONS['${o.lesson}']`), true, o.lesson + ' has no rule');
    for (const [type] of o.spawns ?? []) assert.equal(g.run(`!!UNIT_TYPES['${type}']`), true, type);
  }
  g.run('startTour()');
  const cut = json(g, `TOUR.objectives.flatMap(o => [o.at, ...(o.spawns ?? []).map(s => [s[1], s[2]])]).filter(Boolean)
    .filter(([x, y]) => !isWalkable(x, y) || !findPath(units[0].x, units[0].y, (x + .5) * TILE, (y + .5) * TILE).length)`);
  assert.deepEqual(cut, [], 'lesson spots nobody can walk to');
});

for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 664 }]) test(`a player who does as told finishes the tour at ${size.width}x${size.height}`, () => {
  const g = begin(size), d = new Driver(g, { rng: () => 0.5 });
  assert.equal(g.run('phase'), 'play');
  const seen = [];
  const next = (name, act, seconds) => {
    assert.equal(lesson(g), name);
    seen.push(name);
    g.step(1000 / 30);
    assert.equal(lesson(g), name, name + ' was over before it began');
    act();
    until(g, name, () => lesson(g) !== name, seconds);
  };
  const id = type => g.run(`playerUnits().find(u => u.type === '${type}').id`);
  const spot = () => json(g, 'lessonSpot(currentLesson())');
  const foe = () => { // what the player can click on
    const s = spot(), seenFoes = d.view().seen.map(u => ({ u, d: Math.hypot(u.x - s.x, u.y - s.y) })).sort((a, b) => a.d - b.d);
    assert.ok(seenFoes[0]?.d < 40, `${lesson(g)}: its target can't be seen`);
    return seenFoes[0].u;
  };
  const pick = (...ids) => d.select(ids, d.view());
  const all = () => d.key('q');

  next('select', () => pick(id('hare')));
  next('move', () => { all(); d.move(spot().x, spot().y); });
  next('attack', () => { all(); assert.ok(d.attack(foe())); });
  next('range', () => { pick(id('lancer')); assert.ok(d.attack(foe())); });
  next('sight', () => { pick(id('hare')); d.move(spot().x, spot().y); });
  next('lob', () => { pick(id('mortar')); assert.ok(d.attack(foe())); }, 90);
  assert.ok(g.run("(o => Math.hypot(o.x - playerUnits().find(u => u.type === 'mortar').x, o.y - playerUnits().find(u => u.type === 'mortar').y))(lessonSpot(currentLesson()) ?? tileCentre(TOUR.objectives[6].spawns[0].slice(1)))") < g.run('ULTIMATES.mortar.range'), 'the depot is out of the barrage\'s reach: shells would fall short');
  next('power', () => { const s = spot(); d.power(id('mortar'), d.view(), s.x, s.y); });
  next('heat', () => { all(); d.heatOverride(); });
  next('cool', () => { all(); d.heatOverride(); });
  next('damage', () => {}, 90);
  next('repair', () => { pick(id('bulwark')); d.move(spot().x, spot().y); });
  assert.deepEqual(seen, json(g, 'TOUR.objectives.map(o => o.lesson)'));
  until(g, 'the end screen', () => g.run('phase') === 'over', 6);
  assert.equal(g.run('playerUnits().length'), 4, 'the tour cost a mech');
  assert.match(g.run('dialog.innerHTML'), /Tour complete/);
  press(g, 'campaign');
  assert.match(g.run('dialog.innerHTML'), /Landfall/);
});

test('the lance does not finish the sight lesson by standing still', () => {
  const g = begin();
  while (lesson(g) !== 'sight') { panel(g, 'skip'); g.step(1000 / 30); }
  for (let i = 0; i < 300; i++) g.step(1000 / 30);
  assert.equal(lesson(g), 'sight');
});

test('any lesson can be skipped, and the tour left, without touching a save', () => {
  const played = loadGame();
  played.run('enterCampaign(); campaign.mission = 1; campaign.credits = 77; saveCampaign(); startRun(4)');
  const keep = ['ironfall-campaign', 'ironfall-run', 'ironfall-mode'], saves = keep.map(k => played.storage[k]);
  const g = begin({ storage: played.storage });
  g.step();
  for (let i = g.run('TOUR.objectives.length'); i > 0; i--) { assert.ok(lesson(g)); panel(g, 'skip'); g.step(1000 / 30); }
  assert.equal(lesson(g), null);
  until(g, 'the end screen', () => g.run('phase') === 'over', 6);
  assert.deepEqual(keep.map(k => g.storage[k]), saves, 'finishing the tour changed a save');

  press(g, 'tour-leave');
  press(g, 'tour');
  g.step();
  g.dispatchWindow('keydown', { key: 'Escape', target: {}, preventDefault() {} });
  assert.equal(g.run('phase'), 'paused');
  press(g, 'tour-leave');
  assert.match(g.run('dialog.innerHTML'), /<h2>Play<\/h2>/);
  assert.deepEqual(json(g, '[mode, campaign.mission, campaign.credits]'), ['campaign', 1, 77]);
  assert.equal(g.elements.tour.hidden, true);
  assert.deepEqual(keep.map(k => g.storage[k]), saves, 'leaving the tour changed a save');
  press(g, 'campaign');
  assert.equal(g.run('currentMission().name'), 'Dry Crossing');
});

test('losing the lance offers the tour again', () => {
  const g = begin();
  g.step();
  g.run('for (const u of playerUnits()) damage(u, 1e6, null)');
  until(g, 'the loss screen', () => g.run('phase') === 'over', 10);
  press(g, 'tour');
  assert.deepEqual(json(g, '[phase, playerUnits().length, currentLesson().lesson]'), ['play', 4, 'select']);
});

test('a tour in progress survives a hot reload', () => {
  let snapshot;
  const g = loadGame({ globals: { claude: { hot: { snapshot: fn => { snapshot = fn; } } } } });
  press(g, 'tour');
  for (let i = 0; i < 3; i++) { g.step(1000 / 30); panel(g, 'skip'); }
  g.step(1000 / 30);
  const data = JSON.parse(JSON.stringify(snapshot())), was = lesson(g);
  const again = loadGame({ globals: { claude: { hot: { data } } } });
  assert.equal(lesson(again), was);
  assert.deepEqual(json(again, '[mode, phase, units.length]'), ['tour', 'play', data.units.length]);
  assert.equal(again.elements.tour.hidden, false);
});
