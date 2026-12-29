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
  assert.equal(got.credits, json(g, 'RUN_START_CREDITS'));
  assert.equal(got.won, 0);
});

test('a two-mech contract bunker has half the campaign bunker hull', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    let assault;
    for (const seed of [8, 1, 2, 3, 4, 5, 6, 7, 9, 11, 42]) {
      startRun(seed);
      assault = campaign.board.find(c => c.mission.spawns.some(s => s[0] === 'bunker'));
      if (assault) break;
    }
    takeContract(assault.id);
    showBriefing();
    const run = units.find(u => u.type === 'bunker');
    enterCampaign();
    showBriefing();
    const campaignBunker = units.find(u => u.type === 'bunker');
    return {
      runHp: run.hp, runMax: run.stats.maxHp, table: UNIT_TYPES.bunker.maxHp,
      campaignHp: campaignBunker.hp, campaignMax: campaignBunker.stats.maxHp,
    };
  })()`);
  assert.equal(got.table, 1000);
  assert.equal(got.campaignHp, 1000);
  assert.equal(got.campaignMax, 1000);
  assert.equal(got.runMax, 500, JSON.stringify(got));
  assert.equal(got.runHp, 500, JSON.stringify(got));
});

test('a new Contract Run starts with a damaged Hare and Bulwark, not the campaign four', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    takeContract(campaign.board[0].id);
    showBriefing();
    const run = {
      credits: campaign.credits,
      hangar: (campaign.hangar || []).map(m => m.type),
      deployed: (campaign.deployed || []).length,
      types: playerUnits().map(u => u.type),
      damaged: playerUnits().every(u => u.body.parts.torso.hp / u.body.parts.torso.max <= 0.51),
      chips: (dialog.innerHTML.match(/class="chip/g) || []).length,
    };
    enterCampaign();
    showBriefing();
    return {
      run,
      campaignTypes: playerUnits().map(u => u.type),
      campaignCredits: campaign.credits,
      campaignChips: (dialog.innerHTML.match(/class="chip/g) || []).length,
    };
  })()`);
  assert.deepEqual(got.run.hangar, ['hare', 'bulwark']);
  assert.equal(got.run.deployed, 2);
  assert.deepEqual(got.run.types, ['hare', 'bulwark']);
  assert.equal(got.run.credits, json(g, 'RUN_START_CREDITS'));
  assert.ok(got.run.credits < json(g, 'STARTING_CREDITS'));
  assert.equal(got.run.damaged, true);
  assert.equal(got.run.chips, 2);
  assert.deepEqual(got.campaignTypes, ['hare', 'bulwark', 'lancer', 'mortar']);
  assert.equal(got.campaignCredits, json(g, 'STARTING_CREDITS'));
  assert.equal(got.campaignChips, 4);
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

test('winning a contract shifts standing, banks pay, and counts the win', () => {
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

test('a Contract Run keeps going after eight wins and the save stays', () => {
  const storage = { 'ironfall-campaign': JSON.stringify({ mission: 1, credits: 900, upgrades: { hare: {}, bulwark: {}, lancer: {}, mortar: {} } }) };
  const g = loadGame({ storage });
  const got = json(g, `(() => {
    startRun(8);
    showStarMap();
    const mapStart = dialog.innerHTML;
    for (let i = 0; i < 9; i++) {
      if (!campaign.board.length) refreshBoard();
      takeContract(campaign.board[0].id);
      showBriefing();
      phase = 'play';
      for (const o of objectives) if (o.primary) o.status = 'done';
      endMission(true);
    }
    showStarMap();
    return {
      won: campaign.contractsWon,
      runSaved: localStorage.getItem(RUN_SAVE_KEY),
      campaignMission: JSON.parse(localStorage.getItem(SAVE_KEY)).mission,
      html: dialog.innerHTML,
      mapStart,
      board: campaign.board.length,
      phase,
    };
  })()`);
  assert.equal(got.won, 9, JSON.stringify(got));
  assert.ok(got.runSaved, 'run save cleared after wins');
  assert.equal(got.campaignMission, 1);
  assert.equal(got.board, 3);
  assert.doesNotMatch(got.html, /Tour complete/i);
  assert.doesNotMatch(got.mapStart, /\/ 8/);
  assert.doesNotMatch(got.html, /\/ 8/);
  assert.match(got.html, /9 won/i);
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
  assert.match(got.html, new RegExp(got.employer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('the star map offers a petition for every local power', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    campaign.credits = 5000;
    showDiplomacy();
    const ids = localPowers();
    const offered = [...dialog.innerHTML.matchAll(/data-action="petition" data-faction="([^"]+)"/g)].map(m => m[1]);
    return { ids, offered };
  })()`);
  assert.deepEqual(got.offered.slice().sort(), got.ids.slice().sort());
});

test('star map keeps the board and nests jump, diplomacy, market and standing', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    campaign.credits = 5000;
    showStarMap();
    const map = dialog.innerHTML;
    const hops = WORLDS.filter(o => adjacent(campaign.world, o.id)).map(o => o.id);
    showJump();
    const jump = dialog.innerHTML;
    const jumpIds = [...jump.matchAll(/data-action="travel" data-world="([^"]+)"/g)].map(m => m[1]);
    showDiplomacy();
    const diplo = dialog.innerHTML;
    const offered = [...diplo.matchAll(/data-action="petition" data-faction="([^"]+)"/g)].map(m => m[1]);
    return {
      mapHasTake: /data-action="take"/.test(map),
      mapHasPetition: /data-action="petition"/.test(map),
      mapHasTravel: /data-action="travel"/.test(map),
      mapHasBroker: /data-action="broker"/.test(map),
      mapHasBuy: /data-action="buy-mech"/.test(map),
      mapHasStanding: /class="standing"/.test(map),
      mapHasJumpNav: /data-action="jump"/.test(map),
      mapHasDiploNav: /data-action="diplomacy"/.test(map),
      hops, jumpIds, offered, locals: localPowers(),
      jumpTitle: /<h1>Jump<\\/h1>/.test(jump),
      diploTitle: /<h1>Diplomacy<\\/h1>/.test(diplo),
      diploBroker: /data-action="broker"/.test(diplo),
      diploStanding: /class="standing"/.test(diplo),
    };
  })()`);
  assert.equal(got.mapHasTake, true, JSON.stringify(got));
  assert.equal(got.mapHasPetition, false, 'star map still lists petition buttons');
  assert.equal(got.mapHasTravel, false, 'star map still lists jump buttons');
  assert.equal(got.mapHasBroker, false, 'star map still lists broker');
  assert.equal(got.mapHasBuy, false, 'star map still lists market buys');
  assert.equal(got.mapHasStanding, false, 'star map still lists standing meters');
  assert.equal(got.mapHasJumpNav, true, 'star map missing Jump');
  assert.equal(got.mapHasDiploNav, true, 'star map missing Diplomacy');
  assert.equal(got.jumpTitle, true, JSON.stringify(got));
  assert.deepEqual(got.jumpIds.slice().sort(), got.hops.slice().sort());
  assert.equal(got.diploTitle, true, JSON.stringify(got));
  assert.equal(got.diploBroker, true);
  assert.equal(got.diploStanding, true);
  assert.deepEqual(got.offered.slice().sort(), got.locals.slice().sort());
});

test('mode select splits Play from Company', () => {
  const g = loadGame();
  g.run('showModeSelect()');
  const html = g.run('dialog.innerHTML');
  const cards = [...html.matchAll(/<article class="mode-card[\s\S]*?<\/article>/g)].map(m => m[0]);
  assert.equal(cards.length, 2, 'mode select is not two play cards');
  assert.doesNotMatch(html, /Choose a command/);
  assert.doesNotMatch(html, /Up to four|Authored drops|Seeded tour/);
  assert.match(html, /<h2>Play<\/h2>/);
  assert.match(html, /<h2>Company<\/h2>/);
  assert.doesNotMatch(cards[0], /data-action="heraldry"|data-action="logo"/);
  assert.doesNotMatch(cards[1], /data-action="heraldry"|data-action="logo"/);
  assert.match(html, /data-action="heraldry"/);
  assert.match(html, /data-action="logo"/);
});

test('mode select names start or continue from the saves', () => {
  const g = loadGame();
  const fresh = json(g, `(() => {
    showModeSelect();
    return {
      html: dialog.innerHTML,
      startCampaign: /Start campaign/.test(dialog.innerHTML),
      startRun: /Start run/.test(dialog.innerHTML),
      continueCampaign: /Continue campaign/.test(dialog.innerHTML),
      continueRun: /Continue run/.test(dialog.innerHTML),
      restart: /data-action="restart-campaign"/.test(dialog.innerHTML),
    };
  })()`);
  assert.equal(fresh.startCampaign, true);
  assert.equal(fresh.startRun, true);
  assert.equal(fresh.continueCampaign, false);
  assert.equal(fresh.continueRun, false);
  assert.equal(fresh.restart, false);

  const saved = json(g, `(() => {
    enterCampaign();
    campaign.mission = 1;
    saveCampaign();
    startRun(4);
    campaign.contractsWon = 3;
    saveRun();
    showModeSelect();
    return {
      html: dialog.innerHTML,
      continueCampaign: /Continue campaign/.test(dialog.innerHTML),
      continueRun: /Continue run/.test(dialog.innerHTML),
      campaignLine: dialog.innerHTML.includes('Mission 2 of 3') && dialog.innerHTML.includes(MISSIONS[1].name),
      runLine: dialog.innerHTML.includes('3 won') && dialog.innerHTML.includes(worldById(campaign.world).name),
      restart: /data-action="restart-campaign"/.test(dialog.innerHTML),
      newRun: /data-action="new-run"/.test(dialog.innerHTML),
    };
  })()`);
  assert.equal(saved.continueCampaign, true, saved.html);
  assert.equal(saved.continueRun, true);
  assert.equal(saved.campaignLine, true);
  assert.equal(saved.runLine, true);
  assert.equal(saved.restart, true);
  assert.equal(saved.newRun, true);
});

test('new run and restart campaign ask before wiping a save', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    enterCampaign();
    campaign.mission = 1;
    saveCampaign();
    startRun(9);
    const seed = campaign.seed;
    showModeSelect();
    const click = action => dialog.listeners.click.forEach(fn => fn({
      target: { closest: () => ({ dataset: { action }, disabled: false }) },
    }));
    click('new-run');
    const afterAskRun = { seed: loadRun()?.seed, html: dialog.innerHTML, mode };
    click('new-run-now');
    const afterNew = { seed: campaign.seed, mode, world: campaign.world };
    campaign.seed = seed;
    saveRun();
    showModeSelect();
    click('restart-campaign');
    const afterAskCampaign = { mission: JSON.parse(localStorage.getItem(SAVE_KEY)).mission, html: dialog.innerHTML };
    click('restart-now');
    return {
      afterAskRun, afterNew, afterAskCampaign,
      afterRestart: { mission: campaign.mission, credits: campaign.credits, mode },
    };
  })()`);
  assert.equal(got.afterAskRun.seed, 9, 'new run wiped the live save before confirm');
  assert.match(got.afterAskRun.html, /new-run-now/);
  assert.notEqual(got.afterNew.seed, 9);
  assert.equal(got.afterNew.mode, 'run');
  assert.equal(got.afterAskCampaign.mission, 1, 'restart wiped campaign before confirm');
  assert.match(got.afterAskCampaign.html, /restart-now/);
  assert.equal(got.afterRestart.mission, 0);
  assert.equal(got.afterRestart.credits, json(g, 'STARTING_CREDITS'));
  assert.equal(got.afterRestart.mode, 'campaign');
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

test('a run briefing with no contract held stays on the star map', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    showLab();
    showBriefing();
    return {
      html: dialog.innerHTML,
      contract: campaign.contract,
    };
  })()`);
  assert.equal(got.contract, null);
  assert.match(got.html, /<h1>Ashfall<\/h1>/);
  assert.doesNotMatch(got.html, /Restart campaign/);
  assert.doesNotMatch(got.html, /Mission 1 of 3/);
});

test('star map contract cards include each mission summary', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    showStarMap();
    const summaries = [...dialog.innerHTML.matchAll(/<p class="summary">([^<]*)<\\/p>/g)].map(m => m[1]);
    return { board: campaign.board.map(c => c.mission.summary), summaries };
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
