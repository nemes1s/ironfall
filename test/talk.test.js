// Faction and crew talk: portrait files and cinematic choices.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGame } = require('./harness');
const { paintStats } = require('./png');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));
const root = path.join(__dirname, '..');

const pngSize = file => {
  const buf = fs.readFileSync(file);
  assert.equal(buf.toString('ascii', 1, 4), 'PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), bytes: buf.length };
};

// Primitive fills sit in a handful of colours. Painted portraits do not.
const assertPainted = (file, label) => {
  const s = paintStats(file);
  assert.ok(s.unique >= 1500, label + ' is primitive fills: unique ' + s.unique);
  assert.ok(s.top8 <= 0.70, label + ' is primitive fills: top8 ' + s.top8.toFixed(3));
  assert.ok(s.neigh >= 6, label + ' is primitive fills: neigh ' + s.neigh.toFixed(2));
  return s;
};

test('every faction has an authored portrait file', () => {
  const g = loadGame();
  const ids = json(g, 'Object.keys(FACTIONS)');
  const missing = ids.filter(id => !fs.existsSync(path.join(root, 'assets/portraits', id + '.png')));
  assert.deepEqual(missing, []);
  for (const id of ids) {
    const size = pngSize(path.join(root, 'assets/portraits', id + '.png'));
    assert.ok(size.w >= 200 && size.h >= 280 && size.bytes > 2000, id + ' portrait is an empty box: ' + JSON.stringify(size));
  }
  for (let i = 0; i < 12; i++) {
    const file = path.join(root, 'assets/portraits', 'crew-' + i + '.png');
    assert.ok(fs.existsSync(file), 'missing crew portrait ' + i);
    const size = pngSize(file);
    assert.ok(size.w >= 200 && size.h >= 200 && size.bytes > 2000, 'crew-' + i + ' is an empty box: ' + JSON.stringify(size));
  }
});

test('faction portraits, crew busts and faction scenes are painted, not primitive fills', () => {
  const g = loadGame();
  const ids = json(g, 'Object.keys(FACTIONS)');
  for (const id of ids) {
    const portrait = path.join(root, 'assets/portraits', id + '.png');
    assert.ok(fs.existsSync(portrait), 'missing portrait ' + id);
    assertPainted(portrait, id + ' portrait');
    const scene = path.join(root, 'assets/scenes', id + '.png');
    assert.ok(fs.existsSync(scene), 'missing faction scene ' + id);
    const size = pngSize(scene);
    assert.ok(size.w >= 480 && size.h >= 270 && size.bytes > 8000, id + ' scene is an empty box: ' + JSON.stringify(size));
    assertPainted(scene, id + ' scene');
  }
  for (let i = 0; i < 12; i++) {
    const file = path.join(root, 'assets/portraits', 'crew-' + i + '.png');
    assert.ok(fs.existsSync(file), 'missing crew portrait ' + i);
    assertPainted(file, 'crew-' + i);
  }
});

test('petition opens a portrait dialogue instead of paying at once', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    campaign.credits = 5000;
    showStarMap();
    const id = localPowers()[0];
    const before = { credits: campaign.credits, standing: campaign.standing[id] };
    openFactionTalk(id, 'petition');
    return {
      before,
      after: { credits: campaign.credits, standing: campaign.standing[id] },
      html: dialog.innerHTML,
      id,
    };
  })()`);
  assert.equal(got.after.credits, got.before.credits);
  assert.equal(got.after.standing, got.before.standing);
  assert.match(got.html, /talk-portrait|assets\/portraits\//);
  assert.match(got.html, new RegExp('assets/scenes/' + got.id + '\\.png'));
  assert.match(got.html, /assets\/portraits\/[^"' ]+\.png\?v=/);
  assert.match(got.html, /assets\/scenes\/[^"' ]+\.png\?v=/);
  assert.match(got.html, /data-action="talk-choice"/);
});

test('a matching talker unlocks a cheaper petition choice', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(6);
    campaign.credits = 5000;
    const id = localPowers()[0];
    const locked = talkChoices(id, 'petition').map(c => c.id);
    const hand = makeCrew({ seed: 6, i: 2, origin: id });
    hand.role = 'talker';
    campaign.crew = [hand];
    const open = talkChoices(id, 'petition').map(c => c.id);
    return { locked, open };
  })()`);
  assert.ok(!got.locked.includes('petition-favor'), JSON.stringify(got));
  assert.ok(got.open.includes('petition-favor'), JSON.stringify(got));
});

test('taking a contract opens the employer portrait before the briefing', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    const job = campaign.board[0];
    openFactionTalk(job.employer, 'take', job.id);
    return { contract: campaign.contract, html: dialog.innerHTML, employer: job.employer };
  })()`);
  assert.equal(got.contract, null);
  assert.match(got.html, new RegExp('assets/portraits/' + got.employer + '\\.png\\?v='));
  assert.match(got.html, new RegExp('assets/scenes/' + got.employer + '\\.png\\?v='));
  assert.match(got.html, /data-choice="take-hire"/);
});

test('clicking Take contract opens the employer talk', () => {
  const g = loadGame();
  g.run('startRun(4); showStarMap();');
  const job = json(g, '({ id: campaign.board[0].id, employer: campaign.board[0].employer })');
  g.dispatch('dialog', 'click', {
    target: { closest: () => ({ dataset: { action: 'take', contract: job.id }, disabled: false }) },
  });
  const html = g.run('dialog.innerHTML');
  assert.equal(g.run('campaign.contract'), null);
  assert.match(html, /data-choice="take-hire"/);
  assert.match(html, new RegExp('assets/portraits/' + job.employer + '\\.png\\?v='));
  assert.equal(g.run('talkSession && talkSession.kind'), 'take');
});

test('index scripts share a cache-bust query so take talk cannot load without hashSeed', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/<(?:script src|link rel="stylesheet" href)="([^"]+)"/g)]
    .map(m => m[1])
    .filter(src => !/^https?:/.test(src));
  assert.ok(srcs.includes('style.css') || srcs.some(s => s.startsWith('style.css?')), 'missing style.css');
  const versions = srcs.map(src => src.split('?v=')[1]);
  assert.ok(versions.every(Boolean), 'unbusted local asset: ' + srcs.filter((s, i) => !versions[i]).join(', '));
  assert.equal(new Set(versions).size, 1, 'mixed asset versions: ' + [...new Set(versions)].join(', '));
  const g = loadGame();
  assert.equal(g.run('typeof hashSeed'), 'function');
});

test('crew talk draws a painted crew portrait', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(6);
    const hand = makeCrew({ seed: 6, i: 1, origin: 'unsworn' });
    campaign.crew = [hand];
    openCrewTalk(hand.id);
    return dialog.innerHTML;
  })()`);
  assert.match(got, /talk-portrait/);
  assert.match(got, /assets\/portraits\/crew-\d+\.png\?v=/);
});
