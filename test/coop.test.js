// Co-op end to end: real game copies (headless) playing through the real server (server/, Go).
// Needs Go; without it these are skipped, and `go test` in server/ can't run either.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { loadGame, root } = require('./harness');

const skip = spawnSync('go', ['version']).status !== 0 && 'Go is not installed';
let base, server, dir;
const pages = [];

before(async () => {
  if (skip) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-coop-'));
  const bin = path.join(dir, 'server'), built = spawnSync('go', ['build', '-o', bin, '.'], { cwd: path.join(root, 'server') });
  assert.equal(built.status, 0, String(built.stderr));
  const port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  server = spawn(bin, ['-root', root, '-addr', `127.0.0.1:${port}`]);
  server.log = '';
  server.stderr.on('data', d => { server.log += d; });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; !await fetch(base).then(r => r.ok, () => false); i++) { assert.ok(i < 100, 'server did not start: ' + server.log); await sleep(50); }
});
after(() => { for (const p of pages) p.close(); server?.kill(); if (dir) fs.rmSync(dir, { recursive: true }); });

const sleep = ms => new Promise(done => setTimeout(done, ms));
async function until(what, ok, ms = 20000) {
  for (const end = Date.now() + ms; !ok();) { assert.ok(Date.now() < end, 'timed out: ' + what); await sleep(5); }
}

// A browser tab on the co-op server: its frames run on the real clock.
async function tab(hash = '', { session = {}, ...size } = {}) {
  const build = (await (await fetch(base)).text()).match(/COOP_BUILD = "(\w+)"/)[1], url = new URL(base);
  const location = { hash, search: '', host: url.host, origin: base, pathname: '/', protocol: 'http:', reload() {} };
  const g = loadGame({ ...size, patch: { 'js/coop.js': s => s.replace('const coopSend = ', 'let coopSend = ') }, globals: { // `watch` listens in on it
    COOP_BUILD: build, WebSocket, location, setTimeout, setInterval() {}, fetch: (p, o) => fetch(base + p, o),
    history: { replaceState: (a, b, to) => { location.hash = to.startsWith('#') ? to : ''; } },
    sessionStorage: { getItem: k => session[k] ?? null, setItem: (k, v) => { session[k] = v; }, removeItem: k => { delete session[k]; } },
  } });
  let last = Date.now(), failed = null;
  const timer = setInterval(() => { const now = Date.now(); try { g.step(Math.max(1, now - last)); } catch (e) { failed ??= e; } last = now; }, 16);
  const page = { g, session, location, run: code => { if (failed) throw failed; return g.run(code); },
    press: (action, data = {}) => g.dispatch('dialog', 'click', { target: { closest: () => ({ disabled: false, dataset: { action, ...data } }) } }),
    close() { clearInterval(timer); g.run('{ const s = coop?.socket; coop = null; s?.close(); }'); } };
  pages.push(page);
  return page;
}

async function lobby(n) {
  const all = [await tab()];
  all[0].press('coop-create');
  await until('room', () => all[0].run('!!coop?.room'));
  for (let i = 1; i < n; i++) {
    all.push(await tab(all[0].location.hash, i % 2 ? { width: 390, height: 664 } : {}));
    await until('joined', () => all[i].run('!!coop?.room'));
    all[i].press('coop-ready');
  }
  await until('all ready', () => all[0].run(`coop.room.players.filter(p => p.ready).length === ${n - 1}`));
  return all;
}
async function battle(n, difficulty = 'easy') {
  const all = await lobby(n);
  all[0].run(`coop.difficulty = '${difficulty}'`);
  // Every page notes its state at each turn, to compare the same moment.
  for (const p of all) p.run(watch);
  all[0].press('coop-start');
  await until('begun', () => all.every(p => p.run('!!coop.begun && phase === "play"')));
  return all;
}
const watch = `hashes = {}; { const real = battleHash; const send = coopSend; coopSend = m => { if (m.t === 'hash') hashes[m.turn] = m.h; send(m); }; }`;
const compare = (all, least) => {
  const logs = all.map(p => JSON.parse(p.run('JSON.stringify(hashes)'))), turns = Object.keys(logs[0]).filter(t => logs.every(l => t in l));
  assert.ok(turns.length >= least, `only ${turns.length} turns to compare`);
  for (const t of turns) assert.equal(new Set(logs.map(l => l[t])).size, 1, `split by turn ${t}`);
};
const split = p => server.log.includes(`seed ${p.run('coop.begun.seed')} `); // the server found one that differs
const order = (p, code) => p.run(`giveOrder(${code})`);

test('the menu offers co-op only on pages from the co-op server', { skip }, async () => {
  assert.doesNotMatch(loadGame().run('showModeSelect(); dialog.innerHTML'), /coop-create/);
  assert.match((await tab()).run('showModeSelect(); dialog.innerHTML'), /coop-create/);
});

test('create, share the link, swap a mech, ready, start', { skip }, async () => {
  const [a, b] = await lobby(2);
  assert.match(a.location.hash, /^#coop=[\w-]{22}$/);
  assert.ok(a.run('dialog.innerHTML').includes(base + '/' + a.location.hash), 'the lobby does not show the link');
  b.press('coop-swap', { slot: '0' });
  await until('swap', () => a.run('coop.room.owners[0]') === 1);
  a.press('coop-start');
  await until('begun', () => [a, b].every(p => p.run('phase === "play"')));
  assert.deepEqual(JSON.parse(b.run('JSON.stringify(myUnits().map(u => u.type))')).includes('hare'), true);
  assert.equal(a.run('myUnits().length') + b.run('myUnits().length'), 4);
  const late = await tab(a.location.hash);
  await until('refused', () => /already begun/.test(late.run('dialog.innerHTML')));
});

test('four players: orders from each reach all, and the battles stay the same', { skip }, async () => {
  const all = await battle(4);
  for (const [i, p] of all.entries()) {
    assert.equal(p.run('myUnits().length'), 1);
    order(p, `{ kind: 'move', ids: playerUnits().map(u => u.id), x: 700 + ${i} * 40, y: 1000 }`);
  }
  await until('orders', () => all.every(p => p.run('playerUnits().every(u => u.order === "move")')));
  await until('150 turns', () => all.every(p => p.run('coop.turn') >= 155), 30000);
  compare(all, 3);
  assert.ok(!split(all[0]), server.log);
});

test('pausing stops everyone, and anyone can resume', { skip }, async () => {
  const [a, b] = await battle(2);
  b.g.dispatchWindow('keydown', { key: 'Escape', target: {}, preventDefault() {} });
  await until('paused', () => [a, b].every(p => p.run('phase') === 'paused'));
  assert.match(a.run('dialog.innerHTML'), /Player 2/);
  const at = a.run('missionTime');
  await sleep(300);
  assert.equal(a.run('missionTime'), at);
  assert.equal(b.run('missionTime'), at);
  a.press('resume');
  await until('resumed', () => [a, b].every(p => p.run('phase') === 'play'));
});

test('a player who drops out comes back to the same battle, even after a reload', { skip }, async () => {
  const [a, b] = await battle(2);
  order(a, `{ kind: 'move', ids: myUnits().map(u => u.id), x: 800, y: 1000 }`);
  await until('a snapshot', () => a.run('coop.turn') >= 112, 30000);
  b.close();
  await until('noticed', () => a.run('coop.room.players[1].here') === false);
  const back = await tab(a.location.hash, { session: b.session });
  back.run(watch);
  await until('back in', () => back.run('!!coop?.begun && coop.turns.length < 4 && coop.turn > 112'));
  assert.equal(back.run('localPlayer'), 1);
  assert.equal(back.run('myUnits().length'), 2);
  const from = back.run('coop.turn');
  await until('more turns', () => [a, back].every(p => p.run('coop.turn') > from + 105), 30000);
  compare([a, back], 2);
});

test('a battle that came to differ is put right', { skip }, async () => {
  const [a, b] = await battle(2);
  await until('a snapshot', () => a.run('coop.turn') >= 104, 30000);
  b.run('playerUnits()[0].x += 40; updateSenses(PLAYER)');
  await until('repaired', () => split(a) && b.run('coop.begun.turn') >= 100, 30000);
  const from = b.run('coop.turn');
  await until('later hashes', () => [a, b].every(p => p.run('coop.turn') > from + 55), 30000);
  const last = JSON.parse(a.run('JSON.stringify(hashes)')), t = Math.max(...Object.keys(last));
  assert.equal(JSON.parse(b.run('JSON.stringify(hashes)'))[t], last[t]);
});

test('winning brings everyone back to the lobby with the solo save untouched', { skip }, async () => {
  const [a, b] = await battle(2);
  const saves = [a, b].map(p => JSON.stringify(p.g.storage));
  const at = Math.max(...[a, b].map(p => p.run('coop.turn'))) + 10; // the same turn for both, as a real win would be
  for (const p of [a, b]) p.run(`{ const run = coopTick; coopTick = () => { if (coop.turn === ${at} && coop.tick === 0 && phase === 'play') for (const u of units) if (u.tag === 'bunker') damage(u, 1e6, null); return run(); }; }`);
  await until('won', () => [a, b].every(p => /Mission complete/.test(p.run('dialog.innerHTML'))));
  assert.deepEqual([a, b].map(p => JSON.stringify(p.g.storage)), saves);
  await until('lobby open', () => a.run('coop.room.phase') === 'lobby');
  a.press('coop-lobby'); b.press('coop-lobby');
  assert.match(a.run('dialog.innerHTML'), /coop-start/);
  assert.equal(a.run('coop.mission'), 1);
  b.press('coop-leave');
  assert.equal(b.run('coop'), null);
  assert.equal(b.run('owners'), null);
  assert.equal(b.run('mode'), 'campaign');
});

test('a player whose battle was not over when the leader won is not left on a dead battlefield', { skip }, async () => {
  const [a, b] = await battle(2);
  a.run('for (const u of units) if (u.tag === "bunker") damage(u, 1e6, null)'); // only here, as if b had missed the end
  await until('won', () => /Mission complete/.test(a.run('dialog.innerHTML')));
  await until('b is told', () => b.run('coop.over') && !b.run('overlay.hidden') && /coop-lobby/.test(b.run('dialog.innerHTML')), 5000);
  b.press('coop-lobby');
  assert.match(b.run('dialog.innerHTML'), /coop-ready/);
});

test('a snapshot that could write into the page is refused', () => {
  const g = loadGame();
  g.run('showBriefing()');
  const state = g.run('battleState()');
  assert.equal(g.run(`loadBattleState(${JSON.stringify(state)})`), true);
  for (const bad of [state.replace('"hare"', '"<img src=x>"'), state.replace('"hare"', '"\\u003cimg"'), state.replace('"hare"', '"nobody"'), '{', '{}'])
    assert.equal(g.run(`loadBattleState(${JSON.stringify(bad)})`), false, bad.slice(0, 40));
});
