// Contract Run hub: one grouped tab bar on every hub screen. Layout and pixels in a real
// browser: test/browser/tabs.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { parseButtons } = require('../playtest/driver');

const TABS = ['surface', 'hangar', 'yard', 'jump', 'diplomacy'];
const navOf = (html, cls) => html.match(new RegExp(`<nav class="[^"]*${cls}[^"]*"[^>]*>([\\s\\S]*?)</nav>`))?.[1] ?? '';
const actions = html => parseButtons(html).map(b => b.action);
const current = html => [...html.matchAll(/<button\b([^>]*aria-current="page"[^>]*)>/g)].map(m => m[1].match(/data-action="([^"]+)"/)[1]);
const marked = html => [...html.matchAll(/<button\b[^>]*data-action="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)]
  .filter(m => m[2].includes('tab-mark')).map(m => m[1]);

const open = () => {
  const g = loadGame();
  g.run('startRun(4)');
  const html = () => g.elements.dialog.innerHTML;
  const press = action => g.dispatch('dialog', 'click', { target: { closest: () => ({ dataset: { action }, disabled: false }) } });
  return { g, html, press };
};

test('every hub screen carries the same five tabs and marks where you are', () => {
  const { g, html } = open();
  const screens = [
    ['showStarMap()', 'surface', ['surface', 'starmap']],
    ['showSurface()', 'surface', ['surface', 'starmap']],
    ['showHangar()', 'hangar', ['hangar', 'lab', 'heraldry']],
    ['showLab()', 'hangar', ['hangar', 'lab', 'heraldry']],
    ['showRefit(lanceIds()[0])', 'hangar', ['hangar', 'lab', 'heraldry']],
    ['showShipYard()', 'yard', ['yard', 'crew']],
    ['showCrew()', 'yard', ['yard', 'crew']],
    ['showJump()', 'jump', []],
    ['showDiplomacy()', 'diplomacy', []],
  ];
  for (const [call, tab, subs] of screens) {
    g.run(call);
    const bar = navOf(html(), 'run-tabs');
    assert.deepEqual(actions(bar), TABS, `${call} tab bar`);
    assert.deepEqual(current(bar), [tab], `${call} current tab`);
    assert.deepEqual(actions(navOf(html(), 'run-subtabs')), subs, `${call} sub-tabs`);
  }
});

test('the board leads with contracts; the map lives under Jump', () => {
  const { g, html } = open();
  const board = html();
  assert.doesNotMatch(board, /class="star-map"/, 'board still shows the map');
  assert.doesNotMatch(board, /<small>(Seed|Won)<\/small>/);
  assert.equal(actions(board).filter(a => a === 'yard').length, 1, 'one way to the yard');
  assert.match(board, /<button[^>]*data-action="logo"[^>]*>\s*<svg class="logo-shield"/, 'shield opens Logo');
  g.run('showJump()');
  assert.match(html(), /class="star-map"/);
});

test('Modes and the seed sit in Options only while the hub is open', () => {
  const { g, html, press } = open();
  const box = g.elements['options-run'];
  assert.ok(box, 'no run section in Options');
  assert.ok(!actions(html()).includes('modes'), 'Modes still on the board');
  assert.equal(box.hidden, false);
  assert.match(box.innerHTML, /Seed 4\b/);
  g.dispatch('options-run', 'click', { target: { closest: () => ({ dataset: { action: 'modes' } }) } });
  assert.match(html(), /<h1>Iron Hunger<\/h1>/);
  assert.equal(box.hidden, true);
  press('continue-run');
  assert.equal(box.hidden, false);
});

test('tabs mark a repair or a hire the player can pay for', () => {
  const { g, html } = open();
  const marks = () => { g.run('showStarMap()'); return marked(navOf(html(), 'run-tabs')); };
  g.run('campaign.credits = 0');
  assert.deepEqual(marks(), []);
  g.run('campaign.credits = 9000');
  assert.deepEqual(marks(), ['hangar']);
  g.run('for (const id of lanceIds()) repairMech(id); refreshHirePool()');
  assert.deepEqual(marks(), ['yard']);
  g.run('showShipYard()');
  assert.deepEqual(marked(navOf(html(), 'run-subtabs')), ['crew']);
});

test('campaign and the briefing side of a held contract keep their own nav', () => {
  const { g, html } = open();
  g.run('takeContract(campaign.board[0].id); continueRun()');
  assert.deepEqual(actions(navOf(html(), 'run-tabs')), TABS, 'resumed run lost its tabs');
  g.run('showLab()');
  assert.deepEqual(actions(navOf(html(), 'run-tabs')), TABS);
  g.run('showBriefing(); showLab()');
  assert.equal(navOf(html(), 'run-tabs'), '');
  assert.ok(actions(html()).includes('brief'));
  g.run('enterCampaign(); showLab()');
  assert.equal(navOf(html(), 'run-tabs'), '');
});
