// Colour grade: derived from each mission's conditions, overridable per mission, and drawn
// without WebGL too. What the shader does to pixels is checked by test/browser/post-pixels.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const grades = g => JSON.parse(g.run('JSON.stringify(MISSIONS.map(m => gradeFor(m)))'));

test('every mission names conditions that exist', () => {
  const g = loadGame();
  assert.equal(g.run('MISSIONS.every(m => m.conditions && HOURS[m.conditions.hour] && AIRS[m.conditions.air])'), true);
});

test('each mission is graded its own way, and the grade follows the conditions', () => {
  const g = loadGame();
  const [a, b, c] = grades(g);
  for (const [x, y] of [[a, b], [b, c], [a, c]]) {
    const differing = Object.keys(x).filter(k => x[k] !== y[k]);
    assert.ok(differing.length >= 5, 'too alike: ' + differing);
  }
  g.run("setTune('grade.Dry Crossing.hour', MISSIONS[2].conditions.hour); setTune('grade.Dry Crossing.air', MISSIONS[2].conditions.air)");
  assert.deepEqual(grades(g)[1], c);
});

test('an override changes one value of one mission only', () => {
  const g = loadGame();
  const before = grades(g);
  g.run("setTune('grade.Landfall.saturation', 0.2)");
  const after = grades(g);
  assert.equal(after[0].saturation, 0.2);
  assert.deepEqual([after[1], after[2]], [before[1], before[2]]);
  g.run("setTune('grade.Landfall.saturation', 99)");
  assert.equal(grades(g)[0].saturation, g.run('GRADE_PARAMS.saturation[2]'));
});

test('the briefing states the conditions', () => {
  const g = loadGame();
  g.run('campaign.mission = 1; showBriefing()');
  assert.match(g.elements.dialog.innerHTML, /Noon · blowing dust/);
});

test('without WebGL the grade still draws, on the picture itself', () => {
  const g = loadGame();
  g.run("showBriefing(); var modes = []; Object.defineProperty(ctx, 'globalCompositeOperation', { set: v => modes.push(v), get: () => 'source-over', configurable: true }); applyPost()");
  assert.equal(g.run('post.ready'), false);
  assert.ok(g.run("modes.includes('soft-light') || modes.includes('multiply')"), g.run('modes.join()'));
  g.run("modes.length = 0; setTune('post.enabled', false); applyPost()");
  assert.equal(g.run('modes.length'), 0);
});

// mediump is 16-bit on iOS and Android GPUs: coarser than a pixel on screens over 2048 wide.
// Desktop GPUs run both as 32-bit, so only the source can show it.
test('the post shaders ask for high precision where the GPU has it', () => {
  const g = require('./harness').loadGame();
  for (const shader of ['BLUR_SHADER', 'GRADE_SHADER'])
    assert.match(g.run(shader), /#ifdef GL_FRAGMENT_PRECISION_HIGH\s+precision highp float;\s+#else\s+precision mediump float;\s+#endif/, shader);
});
