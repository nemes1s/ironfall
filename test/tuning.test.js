// The tuning registry behind the debug menu: defaults, saved overrides, bad saved values.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

test('a tunable reads its default, then the saved override, then the default again', () => {
  const storage = {};
  const g = loadGame({ storage });
  g.run("tunables('t', 'Test', { gain: ['Gain', 0.5, 0, 2, 0.1], on: ['On', true] })");
  assert.equal(g.run("tune('t.gain')"), 0.5);
  g.run("setTune('t.gain', 1.5); setTune('t.on', false)");
  assert.equal(g.run("tune('t.gain')"), 1.5);
  assert.equal(g.run("tune('t.on')"), false);
  assert.equal(JSON.parse(storage['ironfall-tuning'])['t.gain'], 1.5);
  g.run("resetTune('t.')");
  assert.equal(g.run("tune('t.gain')"), 0.5);
  assert.equal(g.run("tune('t.on')"), true);
});

test('a saved value of the wrong type or out of range cannot reach the renderer', () => {
  const g = loadGame({ storage: { 'ironfall-tuning': JSON.stringify({ 't.gain': 'NaN', 't.big': 99, 't.tint': 'red' }) } });
  g.run("tunables('t', 'Test', { gain: ['Gain', 0.5, 0, 2, 0.1], big: ['Big', 1, 0, 3, 0.1], tint: ['Tint', '#ff0000'] })");
  assert.equal(g.run("tune('t.gain')"), 0.5);
  assert.equal(g.run("tune('t.big')"), 3);
  assert.equal(g.run("tune('t.tint')"), '#ff0000');
});

test('changing a tunable announces it', () => {
  const g = loadGame();
  g.run("var heard = []; on('tune', e => heard.push(e.key)); setTune('x.y', 1)");
  assert.equal(g.run('heard.join()'), 'x.y');
});

test('saved tuning that is not a table is ignored, not fatal', () => {
  for (const saved of ['1', '"x"', 'true', '[2]', 'null', '{']) {
    const storage = { 'ironfall-tuning': saved };
    const g = loadGame({ storage });
    assert.equal(g.run("tune('fx.glow')"), 1, saved);
    g.run("setTune('fx.glow', 1.5)");
    assert.equal(JSON.parse(storage['ironfall-tuning'])['fx.glow'], 1.5, saved);
  }
});
