// Stat icons: one per upgrade, lab figure and battle counter, each distinct and named in text.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const iconsIn = html => [...html.matchAll(/<svg class="ico" data-stat="(\w+)"/g)].map(m => m[1]);

test('every upgrade row and every figure of a lab card has its icon', () => {
  const g = loadGame();
  g.run('showLab()');
  const card = g.elements.dialog.innerHTML.split('<section')[1];
  const [rows, figures] = card.split('<dl class="stats">');
  assert.deepEqual(iconsIn(rows), ['power', ...JSON.parse(g.run('JSON.stringify(Object.keys(UPGRADES))'))]);
  assert.deepEqual(iconsIn(figures), ['health', 'damage', 'range', 'speed', 'reload', 'cooling']);
  for (const name of ['Health', 'Damage', 'Range', 'Speed', 'Reload', 'Cooling']) assert.match(figures, new RegExp(`<dt>.*?${name}</dt><dd>`), name);
});

test('every player mount role has its own icon', () => {
  const g = loadGame();
  const roles = JSON.parse(g.run(`JSON.stringify([...new Set(ROSTER.flatMap(type => Object.values(BODIES[type].mounts).map(m => m.accepts)))])`));
  const paths = JSON.parse(g.run('JSON.stringify(ICONS)'));
  for (const role of roles) assert.ok(paths[role], role + ' has no icon');
  assert.equal(new Set(roles.map(role => paths[role])).size, roles.length);
});

test('every battle counter has its icon beside its name', () => {
  const g = loadGame();
  g.run("showBriefing(); phase = 'play'; updateHud()");
  const html = g.elements.status.innerHTML;
  assert.deepEqual(iconsIn(html), ['time', 'kills', 'bounty', 'lance']);
  for (const label of ['Time', 'Kills', 'Bounty', 'Lance']) assert.match(html, new RegExp(`</svg>${label}</small>`));
});

test('icons are distinct drawings, hidden from screen readers, and can be switched off', () => {
  const g = loadGame();
  const paths = JSON.parse(g.run('JSON.stringify(Object.values(ICONS))'));
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(paths.every(d => /^M[\d\sMmLlHhVvAaCcQqZz.,-]+$/.test(d)), 'not a path');
  assert.match(g.run("icon('armor')"), /aria-hidden="true"/);
  g.run("setTune('icons.show', false)");
  assert.equal(g.run("icon('armor')"), '');
});

test('counter and stat-grid icons have their own size in the menu', () => {
  const g = require('./harness').loadGame();
  assert.equal(g.run("TUNABLES['icons.small']?.value"), 11);
  assert.match(require('fs').readFileSync(require('path').join(__dirname, '../style.css'), 'utf8'), /\.ico \{[^}]*width: var\(--ico-small/);
});
