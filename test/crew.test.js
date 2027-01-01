// Contract Run crew: hire pool, berths, upkeep, pilot bonus.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('the same seed rebuilds the same hire pool after a local win', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const once = seed => {
      startRun(seed);
      takeContract(campaign.board[0].id);
      showBriefing();
      phase = 'play';
      for (const o of objectives) if (o.primary) o.status = 'done';
      endMission(true);
      return (campaign.hirePool || []).map(c => c.name + ':' + c.role + ':' + c.origin);
    };
    return { a: once(19), b: once(19), c: once(20) };
  })()`);
  assert.deepEqual(got.a, got.b);
  assert.ok(got.a.length >= 1, JSON.stringify(got));
  assert.notDeepEqual(got.a, got.c);
});

test('crew never exceeds the berth cap', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(3);
    campaign.credits = 9000;
    campaign.hirePool = Array.from({ length: 8 }, (_, i) => makeCrew({ seed: 3, i, origin: 'unsworn' }));
    for (const c of campaign.hirePool.slice()) hireCrew(c.id);
    return { n: campaign.crew.length, cap: crewCap() };
  })()`);
  assert.equal(got.n, got.cap);
});

test('unpaid upkeep drops loyalty, then the hand leaves', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(5);
    campaign.credits = 0;
    const hand = makeCrew({ seed: 5, i: 0, origin: 'unsworn' });
    hand.upkeep = 40;
    hand.loyalty = 1;
    campaign.crew = [hand];
    settleCrewUpkeep();
    const afterOne = { n: campaign.crew.length, loyalty: campaign.crew[0]?.loyalty };
    settleCrewUpkeep();
    return { afterOne, left: campaign.crew.length };
  })()`);
  assert.equal(got.afterOne.n, 1);
  assert.ok(got.afterOne.loyalty < 1);
  assert.equal(got.left, 0);
});

test('a wounded pilot does not grant the full bonus', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(8);
    const id = campaign.deployed[0];
    const pilot = makeCrew({ seed: 8, i: 1, origin: 'unsworn' });
    pilot.role = 'pilot';
    pilot.canPilot = true;
    pilot.wound = 0;
    campaign.crew = [pilot];
    campaign.hangar.find(m => m.id === id).pilotId = pilot.id;
    const hale = upgradedStats(id);
    pilot.wound = 1;
    const hurt = upgradedStats(id);
    campaign.hangar.find(m => m.id === id).pilotId = null;
    const bare = upgradedStats(id);
    return { hale: hale.damage, hurt: hurt.damage, bare: bare.damage };
  })()`);
  assert.ok(got.hale > got.bare, JSON.stringify(got));
  assert.ok(got.hurt < got.hale, JSON.stringify(got));
  assert.ok(got.hurt >= got.bare, JSON.stringify(got));
});

test('hands met after a save was loaded never share an id with the crew', () => {
  const storage = {}, first = loadGame({ storage });
  first.run(`startRun(8); campaign.contractsWon = 1; refreshHirePool(); campaign.credits = 9999; hireCrew(campaign.hirePool[0].id); saveRun();`);
  const g = loadGame({ storage }), ids = json(g, `(() => {
    mode = 'run'; campaign = loadRun(); refreshHirePool();
    return [...campaign.crew, ...campaign.hirePool].map(c => c.id);
  })()`);
  assert.ok(ids.length >= 2);
  assert.equal(new Set(ids).size, ids.length, ids.join());
});
