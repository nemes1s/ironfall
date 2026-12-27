// The debug menu: every presentation parameter is on it, edits apply at once, and using it
// never leaks into the battle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const open = () => {
  const g = loadGame();
  g.run("showBriefing(); phase = 'play'; overlay.hidden = true; toggleDebug(true)");
  return g;
};
const html = g => g.elements.debug.innerHTML;
const change = (g, key, value, type = 'range') =>
  g.dispatch('debug', 'input', { target: { dataset: { key }, type, value: String(value), checked: value === true } });
const key = (g, name, target = {}) => g.dispatchWindow('keydown', { key: name, target: { closest: () => null, ...target }, preventDefault() {} });
const inPanel = { closest: selector => selector.includes('#debug') ? {} : null };

test('every declared parameter has a control, and so does every grade value of the mission', () => {
  const g = open();
  const keys = JSON.parse(g.run('JSON.stringify(Object.keys(TUNABLES))'));
  const groups = new Set(keys.map(k => k.split('.')[0]));
  assert.deepEqual([...groups].sort(), ['color', 'fx', 'icons', 'post', 'skins', 'telegraph']);
  for (const k of keys) assert.ok(html(g).includes(`data-key="${k}"`), 'no control for ' + k);
  const name = g.run('currentMission().name');
  for (const param of ['hour', 'air', ...JSON.parse(g.run('JSON.stringify(Object.keys(GRADE_PARAMS))'))])
    assert.ok(html(g).includes(`data-key="grade.${name}.${param}"`), 'no control for grade ' + param);
});

test('a slider, a switch and a colour each reach the registry with their own type', () => {
  const g = open();
  change(g, 'fx.glow', 1.5);
  change(g, 'fx.shockwave', false, 'checkbox');
  change(g, 'color.key', '#ff0000', 'color');
  assert.deepEqual(JSON.parse(g.run("JSON.stringify([tune('fx.glow'), tune('fx.shockwave'), tune('color.key'), PALETTE.key])")), [1.5, false, '#ff0000', '#ff0000']);
});

test('a grade edit applies to this mission only, and reset puts it back', () => {
  const g = open();
  const name = g.run('currentMission().name'), before = g.run('gradeFor(MISSIONS[0]).exposure'), other = g.run('gradeFor(MISSIONS[1]).exposure');
  change(g, `grade.${name}.exposure`, 0.8);
  assert.equal(g.run('gradeFor(MISSIONS[0]).exposure'), 0.8);
  assert.equal(g.run('gradeFor(MISSIONS[1]).exposure'), other);
  g.dispatch('debug', 'click', { target: { closest: () => ({ dataset: { reset: `grade.${name}.` } }) } });
  assert.equal(g.run('gradeFor(MISSIONS[0]).exposure'), before);
});

test('reset all clears every edit', () => {
  const g = open();
  change(g, 'fx.glow', 1.5);
  g.dispatch('debug', 'click', { target: { closest: () => ({ dataset: { reset: '' } }) } });
  assert.equal(g.run("tune('fx.glow')"), 1);
});

test('the backquote key opens and shuts it; keys typed inside stay inside', () => {
  const g = loadGame();
  g.run("showBriefing(); phase = 'play'; overlay.hidden = true; selected = new Set()");
  key(g, '`');
  assert.equal(g.elements.debug.hidden, false);
  key(g, 'q', inPanel);
  assert.equal(g.run('selected.size'), 0, 'a key in the panel reached the game');
  key(g, 'Escape', inPanel);
  assert.deepEqual([g.elements.debug.hidden, g.run('phase')], [true, 'play'], 'Esc shuts the panel and only that');
  key(g, 'q');
  assert.equal(g.run('selected.size'), 4);
});

test('a menu that is shut costs no frames', () => {
  const g = open();
  g.run('toggleDebug(false)');
  g.step(); // the meter's last frame runs out
  const real = g.sandbox.requestAnimationFrame;
  let asked = 0;
  g.sandbox.requestAnimationFrame = fn => { asked++; real(fn); };
  g.step(); g.step();
  assert.equal(asked, 2, 'only the game loop asks for frames');
});

test("a group's reset button clears that group and no other", () => {
  const g = open();
  for (const k of ['post.sharp.amount', 'post.edge.amount', 'post.edge.radius']) change(g, k, 2);
  change(g, 'post.grade', false, 'checkbox');
  const button = html(g).match(/data-reset-group="([^"]*)">Reset edge highlight/);
  assert.ok(button, 'no reset button for the edge group');
  g.dispatch('debug', 'click', { target: { closest: () => ({ dataset: { resetGroup: button[1] } }) } });
  assert.deepEqual(JSON.parse(g.run('JSON.stringify(Object.keys(tuned).sort())')), ['post.grade', 'post.sharp.amount']);
});

test('resizing lab icons leaves the lab, and the keyboard focus, where they are', () => {
  const g = open();
  g.run('showLab(); var rebuilds = 0; const lab = showLab; showLab = () => { rebuilds++; lab(); }');
  change(g, 'icons.size', 24);
  assert.equal(g.run('rebuilds'), 0, 'size is a CSS variable; no rebuild needed');
  change(g, 'icons.show', false, 'checkbox');
  assert.equal(g.run('rebuilds'), 1);
});

test('the grade section follows the campaign to the next mission', () => {
  const g = open();
  g.run('campaign.mission = 1; showBriefing()');
  assert.ok(html(g).includes('data-key="grade.Dry Crossing.exposure"'), 'still editing the last mission');
});
