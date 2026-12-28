// Persistent heraldry purse: marks, skins, holos. Cosmetics never touch the sim.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('buying a skin spends marks, not credits', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    enterCampaign();
    heraldry.marks = 40;
    campaign.credits = 600;
    const credits = campaign.credits;
    const bought = buyHeraldry('skin', 'dusk');
    return {
      bought,
      marks: heraldry.marks,
      credits: campaign.credits,
      spentCredits: credits - campaign.credits,
      owned: heraldry.skins.includes('dusk'),
      price: HERALDRY_SKINS.dusk.price,
    };
  })()`);
  assert.equal(got.bought, true);
  assert.equal(got.spentCredits, 0);
  assert.equal(got.credits, 600);
  assert.equal(got.marks, 40 - got.price);
  assert.equal(got.owned, true);
});

test('wiping a Contract Run leaves the heraldry purse', () => {
  const storage = {};
  const g = loadGame({ storage });
  const got = json(g, `(() => {
    startRun(3);
    heraldry.marks = 22;
    heraldry.skins = ['stock', 'dusk'];
    saveHeraldry();
    endRun();
    return {
      run: localStorage.getItem('ironfall-run'),
      saved: JSON.parse(localStorage.getItem('ironfall-heraldry')),
    };
  })()`);
  assert.equal(got.run, null);
  assert.equal(got.saved.marks, 22);
  assert.ok(got.saved.skins.includes('dusk'));
});

test('heraldry opened from a run briefing returns to that briefing, not Modes', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    takeContract(campaign.board[0].id);
    showBriefing();
    showLab();
    showHeraldry();
    const back = [...dialog.innerHTML.matchAll(/data-action="([^"]+)"/g)].map(m => m[1]);
    return { back, html: dialog.innerHTML };
  })()`);
  assert.ok(got.back.includes('brief') || got.back.includes('lab'), 'heraldry back was ' + got.back.join(','));
  assert.equal(got.back.includes('modes'), false, got.html.slice(0, 400));
});

test('a campaign mech can wear an owned skin without changing combat stats', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    enterCampaign();
    heraldry.skins = ['stock', 'dusk'];
    const before = upgradedStats('hare');
    const worn = equipHeraldry('hare', 'skin', 'dusk');
    const after = upgradedStats('hare');
    const look = heraldryColors({ team: PLAYER, type: 'hare', lanceId: 'hare' });
    return {
      worn,
      damage: [before.damage, after.damage],
      speed: [before.speed, after.speed],
      stripe: look.stripe,
      stock: TEAM_COLORS[PLAYER].stripe,
      html: (showHeraldry(), dialog.innerHTML),
    };
  })()`);
  assert.equal(got.worn, true);
  assert.deepEqual(got.damage[0], got.damage[1]);
  assert.deepEqual(got.speed[0], got.speed[1]);
  assert.notEqual(got.stripe, got.stock);
  assert.match(got.html, /Heraldry|Marks/i);
});

test('the heraldry store and wear cards show each livery, not only its name', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    enterCampaign();
    heraldry.skins = ['stock', 'dusk', 'foundry'];
    heraldry.holos = ['none', 'halo'];
    equipHeraldry('hare', 'skin', 'dusk');
    showHeraldry();
    const html = dialog.innerHTML;
    const plates = [...html.matchAll(/<svg class="livery"[^>]*>/g)].map(m => m[0]);
    return {
      html,
      plates: plates.length,
      duskStore: /data-action="buy-skin"[^>]*data-item="dusk"|data-item="dusk"[^>]*data-action="buy-skin"/.test(html),
      duskPlate: plates.some(p => p.includes('data-skin="dusk"') && p.includes('data-armor="#2a3148"') && p.includes('data-stripe="#c4a46a"')),
      foundryPlate: plates.some(p => p.includes('data-skin="foundry"') && p.includes('data-armor="#3a2c28"') && p.includes('data-stripe="#d4783a"')),
      haloPlate: plates.some(p => p.includes('data-holo="halo"') && p.includes('data-panel="#fff1a8"')),
      hareWorn: /data-mech="hare"[\\s\\S]{0,400}data-skin="dusk"/.test(html) || /data-skin="dusk"[\\s\\S]{0,400}data-mech="hare"/.test(html),
      wearPick: /data-action="wear-skin"[^>]*data-item="dusk"/.test(html) && html.includes('class="livery"'),
    };
  })()`);
  assert.ok(got.plates >= 8, 'heraldry stayed text-only: ' + got.plates + ' livery plates');
  assert.equal(got.duskPlate, true, 'Dusk stripe store card has no armour/stripe plate');
  assert.equal(got.foundryPlate, true, 'Foundry rust store card has no armour/stripe plate');
  assert.equal(got.haloPlate, true, 'Halo holo store card has no panel plate');
  assert.equal(got.wearPick, true, 'wear buttons have no livery plate');
  assert.equal(got.hareWorn, true, 'Hare wear card does not show the worn Dusk livery');
});
