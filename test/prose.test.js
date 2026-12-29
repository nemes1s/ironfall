// Generative Contract Run writing: same inputs, same copy; many meaningful variants.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

const FLAT_TAKE = /wants .+ done against/;
const FLAT_PETITION = /A petition costs coin and buys standing/;
const FLAT_BRIEF = /hires your lance against|wants the .+ relay net|dropped a cache in the|holds the gate on/;
const BAD = /undefined|\{[a-z]+\}|\bthe The\b|\s{2,}|^\s|\s$/i;

const LAYOUTS = [
  {
    spec: {seed: 42, world: 'ashfall', employer: 'unsworn', enemy: 'kade', template: 'assault'},
    reward: 1700,
    spawns: [['turret', 49, 15], ['turret', 42, 17], ['bunker', 46, 18, 'bunker'], ['barrel', 47, 22], ['barrel', 44, 21], ['tank', 50, 18], ['kit111', 42, 20], ['kit111', 43, 15], ['tank', 51, 16], ['barrel', 40, 18], ['barrel', 44, 23], ['barrel', 45, 14], ['barrel', 54, 23], ['barrel', 50, 27], ['barrel', 53, 25], ['barrel', 45, 28], ['barrel', 40, 26], ['barrel', 46, 25]],
    start: [[57, 41], [55, 42], [58, 39], [54, 40]],
    roads: [[56, 41, 60, 26], [60, 26, 46, 18], [56, 41, 42, 33], [42, 33, 46, 18], [60, 26, 53, 26], [46, 18, 43, 25]],
  },
  {
    spec: {seed: 7, world: 'ashfall', employer: 'empire', enemy: 'covenant', template: 'relays'},
    reward: 1571,
    spawns: [['turret', 32, 24], ['turret', 33, 22], ['relay', 36, 26, 'relay'], ['raider', 34, 26], ['raider', 38, 24], ['jammer', 38, 28], ['relay', 46, 12, 'relay'], ['raider', 49, 12], ['kit050', 44, 14], ['relay', 10, 6, 'relay'], ['kit041', 11, 9], ['raider', 27, 15, 'courier', null, {route: [[27, 15], [56, 7]], mark: 'Courier'}]],
    start: [[5, 43], [7, 44], [4, 41], [8, 42]],
    roads: [[6, 43, 22, 37], [22, 37, 36, 26], [36, 26, 46, 12], [36, 26, 10, 6], [36, 26, 42, 38], [42, 38, 56, 37], [36, 26, 27, 15], [46, 12, 56, 7]],
  },
];

test('contract prose is deterministic and does not shift the battle layout', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const spec = { seed: 42, world: START_WORLD, employer: 'unsworn', enemy: 'kade', template: 'assault' };
    const a = generateMission(spec), b = generateMission(spec);
    return {
      same: a.name === b.name && a.briefing === b.briefing && a.summary === b.summary,
      a: { name: a.name, briefing: a.briefing, summary: a.summary, reward: a.reward, spawns: a.spawns, start: a.start, roads: a.map.roads },
    };
  })()`);
  assert.equal(got.same, true);
  assert.ok(got.a.summary && got.a.summary.length > 20, 'missing card summary: ' + JSON.stringify(got.a));
  assert.deepEqual(got.a.spawns, LAYOUTS[0].spawns);
  assert.deepEqual(got.a.start, LAYOUTS[0].start);
  assert.deepEqual(got.a.roads, LAYOUTS[0].roads);
  assert.equal(got.a.reward, LAYOUTS[0].reward);
});

test('same parties and template still yield many briefings across seeds', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const briefs = new Set(), names = new Set(), summaries = new Set();
    for (let seed = 1; seed <= 48; seed++) {
      const m = generateMission({ seed, world: START_WORLD, employer: 'unsworn', enemy: 'ash', template: 'assault' });
      briefs.add(m.briefing); names.add(m.name); summaries.add(m.summary);
      if (${FLAT_BRIEF}.test(m.briefing) || ${BAD}.test(m.briefing) || ${BAD}.test(m.summary) || ${BAD}.test(m.name))
        return { bad: m, briefs: briefs.size };
    }
    return { briefs: briefs.size, names: names.size, summaries: summaries.size, sample: [...briefs][0] };
  })()`);
  assert.ok(got.briefs >= 16, 'briefings stayed a name slot-fill: ' + JSON.stringify(got));
  assert.ok(got.names >= 8, 'job names stayed one template: ' + JSON.stringify(got));
  assert.ok(got.summaries >= 12, 'card summaries stayed a name slot-fill: ' + JSON.stringify(got));
});

test('take, petition and broker talk are spoken lines, not the flat templates', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    campaign.credits = 5000;
    const job = campaign.board[0];
    openFactionTalk(job.employer, 'take', job.id);
    const take = talkLine(talkSession);
    const takeHtml = dialog.innerHTML;
    const id = localPowers()[0];
    openFactionTalk(id, 'petition');
    const petition = talkLine(talkSession);
    openFactionTalk(null, 'broker');
    const broker = talkLine(talkSession);
    return { take, takeHtml, petition, broker, employer: job.employer, enemy: job.enemy, world: campaign.world };
  })()`);
  assert.doesNotMatch(got.take, FLAT_TAKE, got.take);
  assert.doesNotMatch(got.takeHtml, FLAT_TAKE);
  assert.doesNotMatch(got.petition, FLAT_PETITION, got.petition);
  assert.ok(got.take.length >= 80, 'take talk stayed a stub: ' + got.take);
  assert.ok(got.petition.length >= 60, 'petition talk stayed a stub: ' + got.petition);
  assert.ok(got.broker.length >= 60, 'broker talk stayed a stub: ' + got.broker);
  assert.doesNotMatch(got.take + got.petition + got.broker, BAD);
  assert.match(got.take, new RegExp(g.run(`FACTIONS['${got.enemy}'].name`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('name-stripped faction voices still differ', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const strip = text => {
      let s = text;
      for (const f of Object.values(FACTIONS)) s = s.split(f.name).join('FACTION');
      for (const w of WORLDS) s = s.split(w.name).join('WORLD');
      return s;
    };
    const voices = {};
    for (const employer of ['unsworn', 'kade', 'covenant', 'empire', 'quill']) {
      const lines = new Set();
      for (let seed = 1; seed <= 12; seed++) {
        const spec = { seed, world: START_WORLD, employer, enemy: employer === 'kade' ? 'vesper' : 'kade', template: 'gate' };
        const m = generateMission(spec);
        mode = 'run';
        campaign = newRun(seed);
        campaign.board = [{ id: 'job', employer, enemy: spec.enemy, template: 'gate', world: START_WORLD, seed, mission: m }];
        openFactionTalk(employer, 'take', 'job');
        lines.add(strip(talkLine(talkSession)));
        lines.add(strip(m.briefing));
      }
      voices[employer] = [...lines];
    }
    return voices;
  })()`);
  const ids = Object.keys(got);
  for (const id of ids) assert.ok(got[id].length >= 6, id + ' voice barely varied: ' + JSON.stringify(got[id]));
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = new Set(got[ids[i]]), b = got[ids[j]];
    const shared = b.filter(line => a.has(line));
    assert.ok(shared.length <= 1, ids[i] + ' and ' + ids[j] + ' share stripped lines: ' + shared.join(' | '));
  }
});

test('standing, depth, weather and a Riven civil job change the copy', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const spec = { seed: 11, world: 'nightwell', employer: 'vesper', enemy: 'kade', template: 'assault' };
    const cold = generateMission({ ...spec, standing: -30, depth: 0 });
    const trusted = generateMission({ ...spec, standing: 40, depth: 0 });
    const late = generateMission({ ...spec, standing: -30, depth: 8 });
    startRun(11);
    campaign.world = 'nightwell';
    campaign.standing.vesper = -30;
    const m = generateMission({ ...spec, standing: -30, depth: 0 });
    campaign.board = [{ id: 'job', employer: 'vesper', enemy: 'kade', template: 'assault', world: 'nightwell', seed: 11, mission: m }];
    openFactionTalk('vesper', 'take', 'job');
    const coldTalk = talkLine(talkSession);
    campaign.standing.vesper = 40;
    openFactionTalk('vesper', 'take', 'job');
    const warmTalk = talkLine(talkSession);
    const civil = generateMission({ seed: 5, world: 'splitkeep', employer: 'riven', enemy: 'riven', template: 'gate', standing: 0, depth: 2 });
    const weatherHits = [];
    for (let seed = 1; seed <= 16; seed++) {
      const dusk = generateMission({ seed, world: 'nightwell', employer: 'vesper', enemy: 'kade', template: 'cache' });
      const smoke = generateMission({ seed, world: 'magazine', employer: 'ilex', enemy: 'hale', template: 'relays' });
      weatherHits.push(dusk.briefing + ' ' + smoke.briefing);
    }
    return {
      cold: cold.briefing, trusted: trusted.briefing, late: late.briefing,
      coldTalk, warmTalk, civil: civil.briefing + ' ' + civil.name,
      weather: weatherHits.join('\\n'),
    };
  })()`);
  assert.notEqual(got.cold, got.trusted, 'standing did not change the briefing');
  assert.notEqual(got.coldTalk, got.warmTalk, 'standing did not change take talk');
  assert.notEqual(got.cold, got.late, 'depth did not change the briefing');
  assert.match(got.civil, /split|civil|own colour|succession|claimant/i, got.civil);
  assert.match(got.weather, /dusk|night|dark|smoke|foundry|magazine/i, got.weather.slice(0, 240));
});

test('crew talk varies by origin, role and wound', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(6);
    const lines = [];
    const mk = (origin, role, wound, name) => ({ id: name, name, role, origin, wound, canPilot: role === 'pilot', loyalty: 3 });
    for (const hand of [
      mk('unsworn', 'pilot', 0, 'Ash Vale'),
      mk('kade', 'pilot', 0, 'Ash Vale'),
      mk('unsworn', 'talker', 0, 'Ash Vale'),
      mk('unsworn', 'tech', 0, 'Ash Vale'),
      mk('unsworn', 'pilot', 2, 'Ash Vale'),
      mk('covenant', 'talker', 1, 'Mara Holt'),
    ]) lines.push(crewTalkLine(hand));
    return lines;
  })()`);
  assert.equal(new Set(got).size, got.length, 'crew lines collided: ' + JSON.stringify(got));
  for (const line of got) {
    assert.ok(line.length >= 40, 'crew talk stayed a stub: ' + line);
    assert.doesNotMatch(line, BAD);
  }
});

test('every faction has generative voice rows', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    if (typeof PROSE !== 'object' || !PROSE.voice) return ['PROSE.voice missing'];
    const problems = [];
    for (const id of Object.keys(FACTIONS)) {
      const v = PROSE.voice[id];
      if (!v) { problems.push(id + ': no voice'); continue; }
      for (const key of ['hire', 'epithet', 'petition', 'colour']) {
        if (!Array.isArray(v[key]) || v[key].length < 3) problems.push(id + ': ' + key);
      }
    }
    for (const w of WORLDS) if (!PROSE.place?.[w.id] || PROSE.place[w.id].length < 2) problems.push(w.id + ': place');
    return problems;
  })()`);
  assert.deepEqual(got, []);
});

test('raid hunt and extract briefings are their own jobs, not an assault fallback', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const line = template => generateMission({
      seed: 9, world: START_WORLD, employer: 'ilex', enemy: 'kade', template,
    }).briefing + ' ' + generateMission({
      seed: 9, world: START_WORLD, employer: 'ilex', enemy: 'kade', template,
    }).summary;
    return { raid: line('raid'), hunt: line('hunt'), extract: line('extract'), assault: line('assault') };
  })()`);
  assert.notEqual(got.raid, got.assault, 'raid copy fell back to assault');
  assert.match(got.raid, /depot|dump|fuel|magazine|yard/i, got.raid);
  assert.match(got.hunt, /hunt|column|kill|tank|brute|patrol/i, got.hunt);
  assert.match(got.extract, /extract|lift|leave|reach|drop zone|recover/i, got.extract);
});

test('star map cards show the short summary, briefing keeps the longer copy', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    showStarMap();
    const summaries = [...dialog.innerHTML.matchAll(/<p class="summary">([^<]*)<\\/p>/g)].map(m => m[1]);
    takeContract(campaign.board[0].id);
    showBriefing();
    return {
      summaries,
      board: campaign.board.map(c => c.mission.summary),
      briefs: campaign.board.map(c => c.mission.briefing),
      briefHtml: dialog.innerHTML,
    };
  })()`);
  assert.equal(got.summaries.length, 3, JSON.stringify(got));
  assert.deepEqual(got.summaries, got.board);
  assert.ok(got.briefs.every((b, i) => b.length > got.board[i].length), JSON.stringify(got));
  assert.ok(got.briefHtml.includes(got.briefs[0]), 'briefing missing generated situation');
});
