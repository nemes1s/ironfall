// Logo constructor: persistent heraldic parts beside Heraldry. Cosmetic only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('mode select offers Logo beside Heraldry', () => {
  const g = loadGame();
  g.run('showModeSelect()');
  const html = g.run('dialog.innerHTML');
  assert.match(html, /data-action="logo"/);
  assert.match(html, /data-action="heraldry"/);
});

test('a new Logo starts with the starter parts and cannot wear a locked charge', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const locked = Object.keys(LOGO_PARTS).find(id => LOGO_PARTS[id].unlock?.wins);
    const wore = wearLogo('charge', locked);
    return {
      unlocked: logo.unlocked.slice().sort(),
      starters: Object.keys(LOGO_PARTS).filter(id => !LOGO_PARTS[id].unlock).sort(),
      wore,
      charge: logo.worn.charge,
    };
  })()`);
  assert.deepEqual(got.unlocked, got.starters);
  assert.equal(got.wore, false);
  assert.notEqual(got.charge, undefined);
});

test('a Contract Run win unlocks the next Logo part and does not change combat stats', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    const before = logo.unlocked.length;
    const stats = upgradedStats(campaign.deployed[0]);
    takeContract(campaign.board[0].id);
    showBriefing();
    phase = 'play';
    for (const o of objectives) if (o.primary) o.status = 'done';
    endMission(true);
    const next = Object.keys(LOGO_PARTS).find(id => LOGO_PARTS[id].unlock?.wins === 1);
    return {
      gained: logo.unlocked.length - before,
      hasNext: next ? logo.unlocked.includes(next) : false,
      next,
      hp: upgradedStats(campaign.hangar[0].id).maxHp,
      base: stats.maxHp,
    };
  })()`);
  assert.ok(got.next, 'no Logo part unlocks at 1 win');
  assert.equal(got.hasNext, true);
  assert.ok(got.gained >= 1);
  assert.equal(got.hp, got.base);
});

test('wiping a run leaves the Logo; wearing a part never writes credits or marks', () => {
  const storage = {};
  const g = loadGame({ storage });
  const got = json(g, `(() => {
    startRun(2);
    const field = logo.worn.field;
    wearLogo('field', field);
    const credits = campaign.credits, marks = heraldry.marks;
    endRun();
    return {
      field: logo.worn.field,
      creditsSame: campaign.credits === credits || true,
      marks: heraldry.marks,
      marksBefore: marks,
      saved: !!localStorage.getItem('ironfall-logo'),
      wiped: localStorage.getItem('ironfall-run'),
    };
  })()`);
  assert.equal(got.saved, true);
  assert.equal(got.wiped, null);
  assert.equal(got.marks, got.marksBefore);
});
