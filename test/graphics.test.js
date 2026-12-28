// The Graphics option: fewer pixels and cheaper effects for slower machines, the same battle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const LEVELS = ['high', 'medium', 'low'];
const pick = (g, level) => g.dispatch('options', 'change', { target: { dataset: { option: 'graphics' }, type: 'select-one', value: level } });

test('graphics: high by default, and a change resizes the picture at once', () => {
  const g = loadGame();
  g.sandbox.devicePixelRatio = 2;
  g.dispatchWindow('resize');
  assert.equal(g.run('option("graphics")'), 'high');
  const widths = {};
  for (const level of LEVELS) { pick(g, level); widths[level] = g.run('canvas.width / viewW'); }
  assert.deepEqual(widths, { high: 1.5, medium: 1.25, low: 1 });
  assert.equal(JSON.parse(g.storage['ironfall-options']).graphics, 'low');
});

test('graphics: never draws more pixels than the screen has', () => {
  const g = loadGame();
  for (const level of LEVELS) { pick(g, level); assert.equal(g.run('pixelRatio'), 1); }
});

test('graphics: low skips the shader pass and halves the particles', () => {
  const g = loadGame();
  const calls = level => {
    pick(g, level);
    return JSON.parse(g.run(`{ let flat = 0, passes = 0; const was = [flatGrade, postPass, sizePost], ready = post.ready;
      flatGrade = () => flat++; postPass = () => passes++; sizePost = () => {}; post.ready = true;
      post.gl = new Proxy({}, { get: () => () => {} }); post.small = [{}, {}]; post.blur = post.grade = {};
      applyPost(); [flatGrade, postPass, sizePost] = was; post.ready = ready;
      JSON.stringify({ flat, shader: passes > 0, count: fxCount(20) }); }`));
  };
  assert.deepEqual(calls('high'), { flat: 0, shader: true, count: 20 });
  assert.deepEqual(calls('low'), { flat: 1, shader: false, count: 10 });
});

test('graphics: the level never changes the battle', () => {
  const battle = level => {
    const g = loadGame({ storage: { 'ironfall-options': JSON.stringify({ graphics: level }) } });
    return g.run(`seedRandom(7); phase = 'play'; for (const u of playerUnits()) { u.order = 'attack'; u.targetId = units.find(e => e.team === ENEMY).id; }
      for (let i = 0; i < 1200; i++) update(1 / 60);
      JSON.stringify(units.map(u => [u.id, u.x, u.y, u.hp]))`);
  };
  assert.equal(battle('low'), battle('high'));
});

test('plants: every picture is ready when the mission starts, so none is baked mid-battle', () => {
  assert.equal(loadGame().run('showBriefing(); treeCanvases.size'), loadGame().run('TREE_SPRITES.length * 4'));
});
