// World tables for Contract Run: Houses, powers, worlds, jump lanes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('the Archipelago has 12 Houses, the Empire, the Covenant, and minor polities', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const rows = Object.values(FACTIONS);
    return {
      houses: rows.filter(f => f.kind === 'house').map(f => f.id).sort(),
      empire: rows.filter(f => f.kind === 'empire').map(f => f.id),
      covenant: rows.filter(f => f.kind === 'covenant').map(f => f.id),
      minors: rows.filter(f => f.kind === 'minor').map(f => f.id).sort(),
      named: ['vesper','kade','orun','sablewake','meridian','brannoc','ilex','quill','hale','nacre','cinder','riven'],
    };
  })()`);
  assert.deepEqual(got.houses, [...got.named].sort());
  assert.deepEqual(got.empire, ['empire']);
  assert.deepEqual(got.covenant, ['covenant']);
  assert.equal(got.minors.length, 8);
  for (const id of ['glasswater', 'ash', 'redwake', 'survey', 'pilgrim', 'reef', 'debt', 'unsworn'])
    assert.ok(got.minors.includes(id), 'missing minor ' + id);
});

test('every faction kit names a real unit, and every House has a home world', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const problems = [];
    for (const [id, f] of Object.entries(FACTIONS)) {
      if (!f.name || !f.brief) problems.push(id + ': name and brief');
      if (!['house', 'empire', 'covenant', 'minor'].includes(f.kind)) problems.push(id + ': kind');
      if (!f.kit?.length) problems.push(id + ': kit');
      for (const type of f.kit ?? []) if (!UNIT_TYPES[type]) problems.push(id + ': unknown kit ' + type);
      if (f.kind === 'house' && !WORLDS.some(w => w.id === f.home && w.holder === id))
        problems.push(id + ': home ' + f.home);
    }
    return problems;
  })()`);
  assert.deepEqual(got, []);
});

test('18 worlds sit on a connected jump graph, including an Outer Worlds start', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const ids = WORLDS.map(w => w.id);
    const problems = [];
    if (WORLDS.length !== 18) problems.push('worlds ' + WORLDS.length);
    if (new Set(ids).size !== ids.length) problems.push('duplicate world id');
    for (const w of WORLDS) {
      if (!w.name || !FACTIONS[w.holder]) problems.push(w.id + ': holder');
      if (!HOURS[w.conditions?.hour] || !AIRS[w.conditions?.air]) problems.push(w.id + ': conditions');
    }
    const adj = Object.fromEntries(ids.map(id => [id, []]));
    for (const [a, b] of LANES) {
      if (!adj[a] || !adj[b]) { problems.push('lane ' + a + '-' + b); continue; }
      adj[a].push(b); adj[b].push(a);
    }
    const seen = new Set([ids[0]]), q = [ids[0]];
    while (q.length) for (const n of adj[q.pop()]) if (!seen.has(n)) { seen.add(n); q.push(n); }
    if (seen.size !== ids.length) problems.push('lanes not connected');
    if (!WORLDS.some(w => w.id === START_WORLD && FACTIONS[w.holder].kind === 'minor'))
      problems.push('start is not an Outer Worlds hold');
    return problems;
  })()`);
  assert.deepEqual(got, []);
});
