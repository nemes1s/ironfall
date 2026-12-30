// The HUD look: thin chamfered frames, flat colour, yellow over deep blue for ours, orange for
// caution or the ordered target, red for enemy or critical. Computed styles and real pixels are covered by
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

// Hue in degrees and saturation 0..1 of '#rrggbb'.
function hsl(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: d ? d / (1 - Math.abs(max + min - 1)) : 0 };
}
const apart = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const teal = hex => { const { h, s } = hsl(hex); return s > 0.25 && h > 140 && h < 200; };

// RGB of a :root token: '#rrggbb' or 'rgba(r, g, b, a)'.
function tokenRgb(name) {
  const raw = css.match(new RegExp(`--${name}:\\s*([^;]+)`))?.[1].trim();
  if (!raw) return null;
  if (raw[0] === '#') return [1, 3, 5].map(i => parseInt(raw.slice(i, i + 2), 16));
  const n = raw.match(/[\d.]+/g);
  return n ? n.slice(0, 3).map(Number) : null;
}
const hexRgb = ([r, g, b]) => '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('');

test('the average UI blue is slate, not royal', () => {
  const names = ['black', 'glass', 'line', 'mute', 'deep'];
  const sats = names.map(name => {
    const rgb = tokenRgb(name);
    assert.ok(rgb, name + ' missing');
    return hsl(hexRgb(rgb)).s;
  });
  const mean = sats.reduce((a, b) => a + b, 0) / sats.length;
  assert.ok(mean <= 0.42, 'UI blue mean saturation ' + mean.toFixed(3) + ' [' + sats.map(s => s.toFixed(3)).join(', ') + ']');
  assert.ok(sats[4] <= 0.50, 'deep is still royal: ' + sats[4].toFixed(3));
  assert.ok(sats[2] <= 0.55, 'hairline is still electric: ' + sats[2].toFixed(3));
});

test('the key colours are yellow and deep blue, and no teal is left', () => {
  const g = setup();
  const { PALETTE, TEAM_COLORS, DOLL } = JSON.parse(g.run('JSON.stringify({ PALETTE, TEAM_COLORS, DOLL })'));
  assert.ok(hsl(PALETTE.key).h > 40 && hsl(PALETTE.key).h < 60, 'key is not yellow: ' + PALETTE.key);
  assert.ok(hsl(PALETTE.deep).h > 210 && hsl(PALETTE.deep).h < 240, 'deep is not blue: ' + PALETTE.deep);
  assert.ok(apart(hsl(TEAM_COLORS[0].armor).h, hsl(PALETTE.deep).h) < 20, 'our armour is not the deep blue');
  for (const other of ['signal', 'alert']) assert.ok(apart(hsl(PALETTE.key).h, hsl(PALETTE[other]).h) >= 20, other + ' reads like the key yellow');
  assert.ok(apart(hsl(PALETTE.signal).h, hsl(PALETTE.alert).h) >= 30, 'caution reads like danger');
  const inStyle = css.match(/#[0-9a-f]{6}\b/g) ?? [];
  assert.deepEqual([...Object.values(PALETTE), ...Object.values(TEAM_COLORS[0]), ...Object.values(DOLL).filter(v => String(v).startsWith('#')), ...inStyle].filter(teal), []);
});

test('a key colour changed in the debug menu reaches the canvas, the models and the diagram', () => {
  const g = setup();
  g.run("setTune('color.key', '#ff00ff'); setTune('color.deep', '#004400')");
  assert.equal(g.run('PALETTE.key'), '#ff00ff');
  assert.equal(g.run('DOLL.ok'), '#ff00ff');
  assert.equal(g.run('TEAM_DOT[PLAYER]'), '#ff00ff');
  assert.equal(g.run('TEAM_COLORS[PLAYER].stripe'), '#ff00ff');
  assert.notEqual(g.run('TEAM_COLORS[PLAYER].armor'), '#2a57cb');
  g.run("resetTune('color.')");
  assert.equal(g.run('DOLL.ok'), g.run('PALETTE.key'));
  assert.notEqual(g.run('PALETTE.key'), '#ff00ff');
});

test('canvas and stylesheet share the four palette colours', () => {
  const g = setup();
  const got = JSON.parse(g.run(`JSON.stringify({ PALETTE, DOLL, TEAM_DOT })`));
  for (const name of ['key', 'deep', 'signal', 'alert']) assert.equal(token(name), got.PALETTE[name], name);
  assert.deepEqual(got.TEAM_DOT, [got.PALETTE.key, got.PALETTE.alert, got.PALETTE.signal]);
  assert.deepEqual([got.DOLL.ok, got.DOLL.worn, got.DOLL.critical], [got.PALETTE.key, got.PALETTE.signal, got.PALETTE.alert]);
});

test('weapon range ring is ours, never the enemy colour', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    selected = new Set([playerUnits()[0].id]);
    const strokes = [], real = ctx.stroke;
    ctx.stroke = () => strokes.push(ctx.strokeStyle);
    drawRangeRings();
    ctx.stroke = real;
    JSON.stringify({ last: strokes.at(-1), key: PALETTE.key, alert: PALETTE.alert, strokes });
  }`));
  assert.equal(got.last, got.key);
  assert.ok(!got.strokes.includes(got.alert));
});

test('counters are labelled cells; objectives are marked by state', () => {
  const g = setup();
  g.run("kills = 3; bounty = 450; missionTime = 134; objectives[1].status = 'done'; objectives[2].status = 'failed'; updateHud();");
  const status = g.elements.status.innerHTML, tasks = g.elements.objective.innerHTML;
  for (const label of ['Time', 'Kills', 'Bounty', 'Lance']) assert.match(status, new RegExp(`${label}</small>`));
  assert.match(status, /Kills<\/small>03</);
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

// Long copy belongs on a card. A bare paragraph over this length is a wall of text.
const WALL = 80;
const CARD = 'info-card|help-card|mode-card|contract|hull-card|obj-card|pay-card|stat-card|result-card|mech|mod';
const cardClass = new RegExp(`(?:^|[\\s"])(?:${CARD})(?:[\\s"]|$)`);
function stripCards(html) {
  let out = html, prev;
  const re = new RegExp(`<(article|section|div|button)\\b([^>]*\\bclass="[^"]*(?:${CARD})[^"]*"[^>]*)>[\\s\\S]*?<\\/\\1>`, 'gi');
  do { prev = out; out = out.replace(re, ''); } while (out !== prev);
  return out;
}
function wallsOfText(html) {
  const walls = [];
  const bare = stripCards(html);
  for (const m of bare.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length > WALL) walls.push(text.slice(0, 72));
  }
  return walls;
}
function cardsIn(html) {
  return [...html.matchAll(/class="([^"]*)"/g)].filter(m => cardClass.test(' ' + m[1] + ' ')).length;
}

test('between-battle screens use small cards instead of walls of text', () => {
  // Compact enough to wrap on a phone: two columns inside a 390px dialog.
  assert.match(css, /\.card-grid\s*\{[^}]*minmax\(\s*1[2-6]\dpx/);
  const minH = css.match(/\.help-card[^{]*\{[^}]*min-height:\s*(\d+)px/);
  assert.ok(minH && +minH[1] >= 64 && +minH[1] <= 96, 'help cards are not small: ' + (minH?.[1] ?? 'no min-height'));

  const g = loadGame();
  const screens = {
    modes: () => g.run('showModeSelect()'),
    brief: () => g.run('enterCampaign(); showBriefing()'),
    pause: () => g.run("enterCampaign(); showBriefing(); phase = 'play'; overlay.hidden = true; togglePause()"),
    star: () => g.run('startRun(1); showStarMap()'),
    lab: () => g.run('enterCampaign(); showLab()'),
    yard: () => g.run('enterCampaign(); showShipYard()'),
    heraldry: () => g.run('enterCampaign(); showHeraldry()'),
  };
  for (const [name, open] of Object.entries(screens)) {
    open();
    const html = g.elements.dialog.innerHTML;
    assert.ok(cardsIn(html) >= 2, name + ' has fewer than two cards: ' + cardsIn(html));
    assert.deepEqual(wallsOfText(html), [], name + ' still has a wall of text');
  }

  g.run('enterCampaign(); showBriefing()');
  const brief = g.elements.dialog.innerHTML;
  const snip = g.run('MISSIONS[0].briefing').slice(0, 40);
  assert.match(brief, /class="[^"]*info-card/);
  assert.ok(brief.includes(snip), 'briefing situation missing from a card');

  g.run("enterCampaign(); showBriefing(); phase = 'play'; overlay.hidden = true; togglePause()");
  const pause = g.elements.dialog.innerHTML;
  assert.ok((pause.match(/help-card/g) || []).length >= 6, 'pause help is not a card grid');
});

test('controls help is shown per category, on a mouse and on a phone', () => {
  const g = loadGame();
  const html = g.run('controlsHelp()');
  const groups = [...html.matchAll(/<section>\s*<h3>([^<]+)<\/h3>([\s\S]*?)<\/section>/g)]
    .map(([, name, body]) => ({ name, cards: [...body.matchAll(/class="help-card fr ([\w-]*)"><b>([^<]+)/g)].map(m => ({ kind: m[1], title: m[2] })) }));
  assert.deepEqual(groups.map(x => x.name), ['Selection', 'Orders', 'Systems', 'Screen', 'Mechs', 'Field']);
  const cards = groups.flatMap(x => x.cards);
  assert.ok(!cards.some(c => c.title === 'Torso'), 'the torso card is back');
  assert.equal(cards.length, (html.match(/help-card/g) || []).length, 'a card sits outside every category');
  // Neither input may be left with a heading over nothing.
  for (const [mine, other] of [['mouse-help', 'touch-help'], ['touch-help', 'mouse-help']]) {
    for (const x of groups) assert.ok(x.cards.some(c => c.kind !== other), `${x.name} is empty with ${mine}`);
    const titles = cards.filter(c => c.kind !== other).map(c => c.title);
    assert.deepEqual(titles, [...new Set(titles)], 'a control is listed twice with ' + mine);
  }
  for (const open of ['showModeSelect()', 'enterCampaign(); showBriefing()']) {
    g.run(open);
    assert.match(g.elements.dialog.innerHTML, /<summary>Controls and info<\/summary><div class="help">/, open);
  }
});

test('mech lab shows each mech with its diagram, levels as segments', () => {
  const g = loadGame();
  g.run("campaign.credits = 2000; buyUpgrade('hare', 'armor'); showLab()");
  const html = g.elements.dialog.innerHTML;
  assert.equal([...html.matchAll(/<canvas class="doll"[^>]*data-type="(\w+)"/g)].map(m => m[1]).join(), 'hare,bulwark,lancer,mortar');
  assert.ok(html.includes('aria-label="Level 1 of 3"><i class="on"></i><i></i><i></i></span>'), 'bought level not a lit segment');
});
