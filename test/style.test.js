// The HUD look: thin chamfered frames, flat colour, teal for ours, amber for caution or the
// ordered target, red for enemy or critical. Computed styles and real pixels are covered by
// test/browser/style-pixels.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { loadGame, root } = require('./harness');

const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const token = name => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`))?.[1];

const setup = () => {
  const g = loadGame();
  g.run("showBriefing(); phase = 'play'; overlay.hidden = true;");
  return g;
};

test('flat: no shadows, no rounded corners, chamfers cut with clip-path', () => {
  assert.doesNotMatch(css, /box-shadow|text-shadow/);
  const radii = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].map(m => m[1].trim());
  assert.ok(radii.includes('0 !important'), 'no global square-corner rule');
  assert.deepEqual(radii.filter(r => r !== '0 !important'), []);
  assert.match(css, /--cut:\s*polygon\(/);
});

test('canvas and stylesheet share the three status colours', () => {
  const g = setup();
  const got = JSON.parse(g.run(`JSON.stringify({ PALETTE, DOLL, SELECT_COLOR, TEAM_DOT, MARKER_COLOR })`));
  for (const name of ['teal', 'signal', 'alert']) assert.equal(token(name), got.PALETTE[name], name);
  assert.equal(got.SELECT_COLOR, got.PALETTE.teal);
  assert.deepEqual(got.TEAM_DOT, [got.PALETTE.teal, got.PALETTE.alert, got.PALETTE.signal]);
  assert.equal(got.MARKER_COLOR, got.PALETTE.signal);
  assert.deepEqual([got.DOLL.ok, got.DOLL.worn, got.DOLL.critical], [got.PALETTE.teal, got.PALETTE.signal, got.PALETTE.alert]);
});

test('weapon range ring is ours, never the enemy colour', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    selected = new Set([playerUnits()[0].id]);
    const strokes = [], real = ctx.stroke;
    ctx.stroke = () => strokes.push(ctx.strokeStyle);
    drawRangeRings();
    ctx.stroke = real;
    JSON.stringify({ last: strokes.at(-1), teal: PALETTE.teal, alert: PALETTE.alert, strokes });
  }`));
  assert.equal(got.last, got.teal);
  assert.ok(!got.strokes.includes(got.alert));
});

test('counters are labelled cells; objectives are marked by state', () => {
  const g = setup();
  g.run("kills = 3; salvage = 450; missionTime = 134; objectives[1].status = 'done'; objectives[2].status = 'failed'; updateHud();");
  const status = g.elements.status.innerHTML, tasks = g.elements.objective.innerHTML;
  for (const label of ['Time', 'Kills', 'Salvage', 'Lance']) assert.match(status, new RegExp(`<small>${label}</small>`));
  assert.match(status, /<small>Kills<\/small>03</);
  for (const state of ['open', 'done', 'failed']) assert.match(tasks, new RegExp(`<li class="${state}"><i></i>`), state);
  assert.match(tasks, /<em>1 \/ 3<\/em>/);
});

test('briefing heads its sections and says which mission', () => {
  const g = loadGame();
  g.run('showBriefing()');
  const html = g.elements.dialog.innerHTML;
  assert.match(html, /Mission 1 of 3/);
  for (const heading of ['Situation', 'Objectives', 'Pay']) assert.ok(html.includes(`<h2>${heading}</h2>`), heading);
});

test('mech lab shows each mech with its diagram, levels as segments', () => {
  const g = loadGame();
  g.run("campaign.credits = 2000; buyUpgrade('hare', 'armor'); showLab()");
  const html = g.elements.dialog.innerHTML;
  assert.equal([...html.matchAll(/<canvas class="doll"[^>]*data-type="(\w+)"/g)].map(m => m[1]).join(), 'hare,bulwark,lancer,mortar');
  assert.ok(html.includes('aria-label="Level 1 of 3"><i class="on"></i><i></i><i></i></span>'), 'bought level not a lit segment');
});
