// Contract Run: seeded board, standing, travel, diplomacy, permadeath, campaign isolation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('the same seed and choices rebuild the same contract board', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(17);
    const a = campaign.board.map(c => c.id + ':' + c.employer + ':' + c.enemy + ':' + c.template);
    startRun(17);
    const b = campaign.board.map(c => c.id + ':' + c.employer + ':' + c.enemy + ':' + c.template);
    startRun(18);
    const c = campaign.board.map(c => c.id + ':' + c.employer + ':' + c.enemy + ':' + c.template);
    return { a, b, c, world: campaign.world, credits: campaign.credits, won: campaign.contractsWon };
  })()`);
  assert.deepEqual(got.a, got.b);
  assert.notDeepEqual(got.a, got.c);
  assert.equal(got.a.length, 3);
  assert.equal(got.world, json(g, 'START_WORLD'));
  assert.equal(got.credits, json(g, 'STARTING_CREDITS'));
  assert.equal(got.won, 0);
});

test('a power with standing below the hire floor offers no contract', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(5);
    const employer = campaign.board[0].employer;
    campaign.standing[employer] = HIRE_FLOOR - 1;
    refreshBoard();
    return { employer, offered: campaign.board.map(c => c.employer), floor: HIRE_FLOOR };
  })()`);
  assert.ok(!got.offered.includes(got.employer), JSON.stringify(got));
  assert.ok(got.offered.length >= 1, 'board emptied');
});

test('travel only follows a jump lane and charges the jump fee', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(9);
    const here = campaign.world, credits = campaign.credits;
    const far = WORLDS.map(w => w.id).find(id => id !== here && !adjacent(here, id));
    const hop = WORLDS.map(w => w.id).find(id => adjacent(here, id));
    const blocked = travelTo(far);
    const moved = travelTo(hop);
    return { blocked, moved, far, hop, here, after: campaign.world, spent: credits - campaign.credits, fee: JUMP_FEE };
  })()`);
  assert.equal(got.blocked, false);
  assert.equal(got.moved, true);
  assert.equal(got.after, got.hop);
  assert.equal(got.spent, got.fee);
});

test('petition and broker spend credits and raise standing', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    campaign.credits = 5000;
    const id = localPowers()[0];
    const before = campaign.standing[id], credits = campaign.credits;
    const petitioned = petition(id);
    const afterPetition = { standing: campaign.standing[id], spent: credits - campaign.credits };
    const [a, b] = localRivals();
    const sa = campaign.standing[a], sb = campaign.standing[b], mid = campaign.credits;
    const brokered = broker();
    return {
      petitioned, brokered, before, afterPetition,
      petitionCost: PETITION_COST, brokerCost: BROKER_COST,
      riseA: campaign.standing[a] - sa, riseB: campaign.standing[b] - sb,
      brokerSpent: mid - campaign.credits,
    };
  })()`);
  assert.equal(got.petitioned, true);
  assert.ok(got.afterPetition.standing > got.before);
  assert.equal(got.afterPetition.spent, got.petitionCost);
  assert.equal(got.brokered, true);
  assert.ok(got.riseA > 0 && got.riseB > 0);
  assert.equal(got.brokerSpent, got.brokerCost);
});

test('winning a contract shifts standing, banks pay, and counts toward the tour', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(21);
    const job = campaign.board[0];
    takeContract(job.id);
    showBriefing();
    phase = 'play';
    const emp = campaign.standing[job.employer], foe = campaign.standing[job.enemy], credits = campaign.credits;
    for (const o of objectives) if (o.primary) o.status = 'done';
    endMission(true);
    return {
      won: campaign.contractsWon,
      emp: campaign.standing[job.employer] - emp,
      foe: campaign.standing[job.enemy] - foe,
      paid: campaign.credits - credits,
      reward: job.mission.reward,
      phase, mode,
    };
  })()`);
  assert.equal(got.won, 1);
  assert.ok(got.emp > 0, JSON.stringify(got));
  assert.ok(got.foe < 0, JSON.stringify(got));
  assert.ok(got.paid >= got.reward, JSON.stringify(got));
});

test('eight won contracts complete the tour and clear the run save', () => {
  const storage = { 'ironfall-campaign': JSON.stringify({ mission: 1, credits: 900, upgrades: { hare: {}, bulwark: {}, lancer: {}, mortar: {} } }) };
  const g = loadGame({ storage });
  const got = json(g, `(() => {
    startRun(8);
    for (let i = 0; i < TOUR_CONTRACTS; i++) {
      if (!campaign.board.length) refreshBoard();
      takeContract(campaign.board[0].id);
      showBriefing();
      phase = 'play';
      for (const o of objectives) if (o.primary) o.status = 'done';
      endMission(true);
    }
    return {
      tour: TOUR_CONTRACTS,
      runSaved: localStorage.getItem(RUN_SAVE_KEY),
      campaignMission: JSON.parse(localStorage.getItem(SAVE_KEY)).mission,
      html: dialog.innerHTML,
    };
  })()`);
  assert.equal(got.runSaved, null);
  assert.equal(got.campaignMission, 1);
  assert.match(got.html, /Tour complete/i);
});

test('a wiped lance ends the run, deletes the run save, and leaves the campaign save', () => {
  const campaignSave = JSON.stringify({ mission: 2, credits: 1400, upgrades: { hare: {}, bulwark: {}, lancer: {}, mortar: {} } });
  const g = loadGame({ storage: { 'ironfall-campaign': campaignSave } });
  const got = json(g, `(() => {
    startRun(3);
    takeContract(campaign.board[0].id);
    showBriefing();
    phase = 'play';
    saveCampaign();
    const hadRun = !!localStorage.getItem(RUN_SAVE_KEY);
    endMission(false);
    return {
      hadRun,
      runSaved: localStorage.getItem(RUN_SAVE_KEY),
      campaign: localStorage.getItem(SAVE_KEY),
      html: dialog.innerHTML,
      mode,
    };
  })()`);
  assert.equal(got.hadRun, true);
  assert.equal(got.runSaved, null);
  assert.equal(got.campaign, campaignSave);
  assert.match(got.html, /Run over|Lance lost/i);
});

test('standing stays inside -100..100 and run credits never go negative', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(6);
    campaign.standing.kade = 99;
    campaign.credits = PETITION_COST;
    petition('kade');
    petition('kade');
    const hop = WORLDS.map(w => w.id).find(id => adjacent(campaign.world, id));
    travelTo(hop);
    return {
      standing: campaign.standing.kade,
      credits: campaign.credits,
      all: Object.values(campaign.standing),
    };
  })()`);
  assert.ok(got.standing <= 100 && got.standing >= -100);
  assert.ok(got.credits >= 0);
  assert.ok(got.all.every(n => n >= -100 && n <= 100));
});

test('Empire and Covenant contracts stay off the board until three House jobs are won', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(12);
    const early = [];
    for (let hop = 0; hop < 6; hop++) {
      early.push(...campaign.board.map(c => FACTIONS[c.employer].kind));
      const next = WORLDS.map(w => w.id).find(id => adjacent(campaign.world, id));
      campaign.credits += JUMP_FEE;
      travelTo(next);
    }
    campaign.houseJobs = 3;
    refreshBoard();
    const laterKinds = new Set();
    for (let hop = 0; hop < 10; hop++) {
      campaign.board.forEach(c => laterKinds.add(FACTIONS[c.employer].kind));
      const next = WORLDS.map(w => w.id).find(id => adjacent(campaign.world, id));
      campaign.credits += JUMP_FEE;
      if (next) travelTo(next); else refreshBoard();
    }
    return { earlyClash: early.some(k => k === 'empire' || k === 'covenant'), later: [...laterKinds] };
  })()`);
  assert.equal(got.earlyClash, false, JSON.stringify(got));
});

test('contract employers are local to the current world or a neighbour', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(17);
    const local = id => {
      const home = FACTIONS[id].home;
      return home === campaign.world || adjacent(campaign.world, home) || FACTIONS[id].kind === 'minor' && FACTIONS[id].home === campaign.world;
    };
    const here = campaign.board.map(c => c.employer);
    const hop = WORLDS.map(w => w.id).find(id => adjacent(campaign.world, id));
    travelTo(hop);
    const there = campaign.board.map(c => c.employer);
    return {
      here, there, hop,
      remoteHere: here.filter(id => !local(id) && FACTIONS[id].kind === 'house'),
      remoteThere: there.filter(id => {
        const home = FACTIONS[id].home;
        return FACTIONS[id].kind === 'house' && home !== campaign.world && !adjacent(campaign.world, home);
      }),
    };
  })()`);
  assert.deepEqual(got.remoteHere, [], JSON.stringify(got));
  assert.deepEqual(got.remoteThere, [], JSON.stringify(got));
});

test('a won contract debrief names the employer who hired the lance', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    let picked = null;
    for (let seed = 1; seed <= 40 && !picked; seed++) {
      startRun(seed);
      const job = campaign.board[0];
      takeContract(job.id);
      showBriefing();
      phase = 'play';
      for (const o of objectives) if (o.primary) o.status = 'done';
      endMission(true);
      const next = campaign.board?.[0]?.employer;
      if (next && next !== job.employer) picked = {
        employer: FACTIONS[job.employer].name,
        nextName: FACTIONS[next].name,
        html: dialog.innerHTML,
      };
    }
    return picked || { employer: '', nextName: '', html: '' };
  })()`);
  assert.ok(got.employer, 'no seed produced a debrief whose next board employer differs');
  assert.match(got.html, new RegExp('Standing with ' + got.employer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('the star map offers a petition for every local power', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    campaign.credits = 5000;
    showStarMap();
    const ids = localPowers();
    const offered = [...dialog.innerHTML.matchAll(/data-action="petition" data-faction="([^"]+)"/g)].map(m => m[1]);
    return { ids, offered };
  })()`);
  assert.deepEqual(got.offered.slice().sort(), got.ids.slice().sort());
});

test('mode select remembers the last command', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(2);
    showModeSelect();
    const afterRun = (dialog.innerHTML.match(/data-action="([^"]+)"[^>]*data-focus/) || [])[1];
    enterCampaign();
    showModeSelect();
    const afterCampaign = (dialog.innerHTML.match(/data-action="([^"]+)"[^>]*data-focus/) || [])[1];
    return { afterRun, afterCampaign, remembered: localStorage.getItem(MODE_KEY) };
  })()`);
  assert.equal(got.afterRun, 'continue-run');
  assert.equal(got.afterCampaign, 'campaign');
  assert.equal(got.remembered, 'campaign');
});

test('star map contract cards include each mission summary', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    showStarMap();
    const summaries = [...dialog.innerHTML.matchAll(/<p class="summary">([^<]*)<\\/p>/g)].map(m => m[1]);
    return { board: campaign.board.map(c => c.mission.briefing), summaries };
  })()`);
  assert.equal(got.summaries.length, 3, JSON.stringify(got));
  assert.deepEqual(got.summaries, got.board);
});

test('the star map names every world and marks the lance’s current hold', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(3);
    showStarMap();
    return { html: dialog.innerHTML, worlds: WORLDS.map(w => w.name), here: worldById(campaign.world).name };
  })()`);
  for (const name of got.worlds) assert.match(got.html, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(got.html, /star-map|data-world=/);
  assert.match(got.html, new RegExp(got.here));
});
