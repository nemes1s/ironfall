// Co-op end to end: real game copies (headless) playing through the real server (server/, Go), as under
// `npm run coop`: no accounts, whoever has the link gets a seat. With accounts: battles.test.js, account.test.js.
// Needs Go; without it these are skipped, and `go test` in server/ can't run either.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { loadGame, root } = require('./harness');

const skip = spawnSync('go', ['version']).status !== 0 && 'Go is not installed';
let base, server, dir, startServer;
const pages = [];

before(async () => {
  if (skip) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-coop-'));
  const bin = path.join(dir, 'server'), built = spawnSync('go', ['build', '-o', bin, '.'], { cwd: path.join(root, 'server') });
  assert.equal(built.status, 0, String(built.stderr));
  const port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  base = `http://127.0.0.1:${port}`;
  startServer = async () => {
    server = spawn(bin, ['-root', root, '-addr', `127.0.0.1:${port}`], { env: { ...process.env, COOP_KEY: 'k'.repeat(32) } });
    server.log = '';
    server.stderr.on('data', d => { server.log += d; });
    for (let i = 0; !await fetch(base).then(r => r.ok, () => false); i++) { assert.ok(i < 100, 'server did not start: ' + server.log); await sleep(50); }
  };
  await startServer();
});
afterEach(() => { for (const p of pages.splice(0)) try { p.close(); } catch {} });
after(() => { for (const p of pages) try { p.close(); } catch {} server?.kill(); if (dir) fs.rmSync(dir, { recursive: true }); });

const sleep = ms => new Promise(done => setTimeout(done, ms));
async function until(what, ok, ms = 20000) {
  for (const end = Date.now() + ms; !ok();) { assert.ok(Date.now() < end, 'timed out: ' + what); await sleep(5); }
}

// A browser tab on the co-op server: its frames run on the real clock.
async function tab(hash = '', { session = {}, ...size } = {}) {
  const build = (await (await fetch(base)).text()).match(/COOP_BUILD = "(\w+)"/)[1], url = new URL(base);
  const location = { hash, search: '', host: url.host, origin: base, pathname: '/', protocol: 'http:', reload() {} };
  const g = loadGame({ ...size, patch: { 'js/coop.js': s => s.replace('const coopSend = ', 'let coopSend = ') }, globals: { // `watch` listens in on it
    COOP_BUILD: build, WebSocket, location, setTimeout, setInterval() {}, fetch,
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

// A new battle, or past the screen an invite opens: only Join takes a place.
async function open(page, action = 'coop-create') {
  page.press(action);
  await until('in', () => page.run('!!coop?.room'));
}
async function enter(page) {
  await until('asked to join', () => /coop-join/.test(page.run('dialog.innerHTML')));
  await open(page, 'coop-join');
}
async function lobby(n) {
  const all = [await tab()];
  await open(all[0]);
  for (let i = 1; i < n; i++) {
    all.push(await tab(all[0].location.hash, i % 2 ? { width: 390, height: 664 } : {}));
    await enter(all[i]);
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
  late.press('coop-join');
  await until('refused', () => /already begun/.test(late.run('dialog.innerHTML')));
});

test('opening the link takes no place until Join, and the same browser never takes two', { skip }, async () => {
  const a = await tab();
  await open(a);
  const preview = await tab(a.location.hash); // Telegram's own browser, say
  await sleep(300);
  assert.match(preview.run('dialog.innerHTML'), /coop-join/);
  assert.equal(preview.run('coop'), null, 'connected before Join');
  assert.equal(a.run('coop.room.players.length'), 1);
  const b = await tab(a.location.hash);
  await enter(b);
  await until('two', () => a.run('coop.room.players.length') === 2);
  b.close();
  await until('b away', () => a.run('coop.room.players[1].here') === false);
  const again = await tab(a.location.hash, { storage: b.g.storage });
  await enter(again);
  assert.equal(again.run('localPlayer'), 1);
  await until('b back', () => a.run('coop.room.players[1].here'));
  assert.equal(a.run('coop.room.players.length'), 2);
});

test('without accounts players are numbered, and no name can write into the page', { skip }, async () => {
  const [a, b] = await lobby(2);
  assert.deepEqual([a.run('playerName(0)'), b.run('playerName(0)')], ['Player 1 (you)', 'Player 1']);
  a.run(`COOP_MESSAGES.room({ ...coop.room, players: [{ seat: 0, here: true, name: 'Scarlet Harrier 77' }, { seat: 1, here: true, name: '<img src=x onerror=1>' }] })`); // even from a bad server
  assert.match(a.run('dialog.innerHTML'), /Scarlet Harrier 77 \(you\)/, 'a long callsign is cut');
  assert.doesNotMatch(a.run('dialog.innerHTML + coopNote()'), /<img/);
});

test('a second window of the same browser takes the seat; the first says so, stays out, and can take it back', { skip }, async () => {
  const [a, b] = await battle(2);
  const second = await tab(a.location.hash, { storage: b.g.storage });
  await enter(second);
  await until('told', () => /data-action="coop-here"/.test(b.run('dialog.innerHTML')));
  await until('in the battle', () => second.run('!!coop?.begun && localPlayer === 1 && phase === "play"'));
  await sleep(1500); // longer than the first tries of a page that lost its line
  assert.equal(b.run('coop'), null, 'it came back by itself');
  assert.equal(second.run('!!coop?.socket && !coop.tries'), true);
  b.press('coop-here');
  await until('taken back', () => b.run('!!coop?.begun && localPlayer === 1') && second.run('coop') === null);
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

// The page's way to the server: `down` makes every new socket fail, as with no network.
const network = (p, down) => p.run(down ? `realSocket ??= WebSocket; WebSocket = class { constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 3; this.onclose?.(); }, 5); } close() {} send() {} }; 1` : `WebSocket = realSocket; 1`);

test('a connection that dies without a word is noticed, shown, retried, and the battle goes on', { skip }, async () => {
  const [a, b] = await battle(2);
  b.run('realSocket = null; 1');
  network(b, true);
  b.run('coop.socket.onmessage = null; 1'); // nothing arrives any more, and no close event either
  await until('the lost screen', () => /Connection lost/.test(b.run('dialog.innerHTML')) && !b.run('overlay.hidden'), 12000);
  assert.match(b.run('dialog.innerHTML'), /coop-retry[^]*coop-leave/);
  await until('the other is told', () => /Player 2 lost connection/.test(a.run('coop.notice?.text ?? ""')));
  assert.ok(b.run('coop.tries') >= 2);
  a.run('coop.notice = null; 1'); // the news is over, the player still missing
  assert.match(a.run('coopNote()'), /Player 2 lost connection\. Their mechs pass on in (5|10|15) s/);
  a.run('owners = owners.map(() => 0); 1');
  assert.match(a.run('coopNote()'), /Player 2 is away/);
  a.run('owners = [0, 1, 0, 1]; 1');
  network(b, false);
  b.press('coop-retry');
  await until('back in', () => b.run('!!coop.socket && coop.tries === 0 && coop.turns.length < 4 && overlay.hidden && phase === "play"'), 5000);
  const from = b.run('coop.turn');
  await until('later hashes', () => [a, b].every(p => p.run('coop.turn') > from + 55), 30000);
  compare([a, b], 1);
});

test('retries slow down, and coming back online retries at once', { skip }, async () => {
  const [a, b] = await lobby(2);
  b.run('realSocket = null; 1');
  network(b, true);
  assert.ok(b.run('RETRY_MS.every((ms, i) => !i || ms > RETRY_MS[i - 1]) && RETRY_MS.at(-1) <= 10000'));
  b.run('coop.socket.close(); 1');
  await until('a few tries', () => b.run('coop.tries') >= 3);
  network(b, false);
  for (const f of b.g.listeners.online) f();
  await until('back in the lobby', () => /Lobby/.test(b.run('dialog.innerHTML')) && b.run('coop.tries') === 0, 1500);
  await until('seen', () => a.run('coop.room.players.every(p => p.here)'));
});

test('leaving a battle asks first, unpauses it, and hands the mechs over at once', { skip }, async () => {
  const [a, b] = await battle(2);
  b.run('togglePause()');
  await until('paused', () => [a, b].every(p => p.run('phase') === 'paused'));
  b.press('coop-quit');
  assert.match(b.run('dialog.innerHTML'), /Leave the battle\?[^]*can.t come back/);
  b.press('coop-stay');
  assert.match(b.run('dialog.innerHTML'), /Paused/);
  b.press('coop-quit'); b.press('coop-leave');
  assert.equal(b.run('coop'), null);
  await until('mechs handed over and running', () => a.run('phase === "play" && myUnits().length === 4'), 3000);
  assert.match(a.run('coopNote()'), /Player 2 left the battle\. You now command Bulwark, Mortar/);
  a.run('coop.turns.push(...Array.from({ length: 21 }, () => ({ n: coop.turn, cmds: [] }))); 1');
  assert.match(a.run('coopNote()'), /Player 2 left the battle\. You now command Bulwark, Mortar/);
  assert.equal(a.run('coop.room.players.length'), 1);
});

test('a tab closed by mistake gets its seat back from the link', { skip }, async () => {
  const [a, b] = await battle(2);
  b.close();
  const back = await tab(a.location.hash, { storage: b.g.storage }); // same browser, new tab: no session
  back.press('coop-join');
  await until('back in', () => back.run('!!coop?.begun'));
  assert.equal(back.run('localPlayer'), 1);
});

test('the battle outlives a crash of the server', { skip }, async () => {
  for (const p of pages.splice(0)) p.close();
  const [a, b] = await battle(2);
  order(b, `{ kind: 'move', ids: myUnits().map(u => u.id), x: 800, y: 1000 }`);
  await until('under way', () => a.run('coop.turn') >= 60 && b.run('coop.turn') >= 60);
  const was = a.run('missionTime'), seed = a.run('coop.begun.seed');
  server.kill('SIGKILL');
  await until('noticed', () => [a, b].every(p => p.run('coop.tries') > 0));
  await startServer();
  await until('running again', () => [a, b].every(p => p.run('coop.tries === 0 && overlay.hidden && phase === "play" && !!coop.room && coop.room.phase === "battle"') && p.run('missionTime') > was + 1));
  assert.deepEqual([a, b].map(p => p.run('coop.begun.seed')), [seed, seed]);
  assert.deepEqual([a, b].map(p => p.run('myUnits().length')), [2, 2]);
  assert.ok(a.run(`playerUnits().filter(u => u.order === 'move' || Math.hypot(u.x - 800, u.y - 1000) < 200).length`) >= 2, 'the order given before the crash still stands');
  const from = a.run('coop.turn');
  await until('later hashes', () => [a, b].every(p => p.run('coop.turn') > from + 105), 30000);
  compare([a, b], 2);
  assert.doesNotMatch(server.log, /out of sync/);
  assert.doesNotMatch(a.run('coop.notice?.text ?? ""'), /left the battle/);
});

test('a hiccup does not leave the battle running late for good', { skip }, async () => {
  const [, b] = await battle(2);
  // Two turns in hand are 200 ms of needless delay: 4 ticks' time runs 5.
  assert.equal(b.run(`coop.tick = 1; coop.time = 0; coop.turns = [{ n: 900 }, { n: 901 }]; coopFrame(4.01 / 60); coop.tick`), 0);
  assert.equal(b.run(`coop.tick = 1; coop.time = 0; coop.turns = [{ n: 900 }]; coopFrame(4.01 / 60); coop.tick`), 5);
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

// ---- Duels: the same rooms, but the battle runs on the server (server/referee.js) ----------------

async function duel() {
  const a = await tab(), { session } = a;
  await open(a, 'duel-create');
  await until('a duel', () => a.run('!!coop.room.duel'));
  const b = await tab(a.location.hash, { width: 390, height: 664 });
  await until('the invite', () => /You are challenged to a duel/.test(b.run('dialog.innerHTML')));
  await enter(b);
  return { a, b, session };
}
async function fighting() {
  const all = await duel();
  all.b.press('coop-ready');
  await until('ready', () => all.a.run('coop.room.players.length === 2 && coop.room.players[1].ready'));
  all.a.press('coop-start');
  await until('begun', () => [all.a, all.b].every(p => p.run(`mode === 'duel' && phase === 'play' && units.length > 0`)));
  return all;
}

test('a duel: a link for two, a lance each, and nothing of the other one in the page', { skip }, async () => {
  const { a, b } = await fighting();
  assert.match(a.location.hash, /^#duel=[\w-]{22}$/);
  for (const p of [a, b]) {
    assert.equal(p.run('playerUnits().length'), 4);
    assert.equal(p.run('units.filter(u => u.team === ENEMY).length'), 0);
    assert.doesNotMatch(p.run('statusPanel.innerHTML'), /Bounty/);
  }
  assert.ok(a.run('playerUnits().every(u => u.x < WORLD_W / 3)') && b.run('playerUnits().every(u => u.x > WORLD_W / 1.5)'), 'not in opposite corners');
  const from = JSON.parse(b.run('JSON.stringify([playerUnits()[0].x, playerUnits()[0].y])'));
  order(b, `{ kind: 'move', ids: playerUnits().map(u => u.id), x: ${from[0] - 250}, y: ${from[1] + 40} }`);
  await until('b walks', () => b.run(`Math.hypot(playerUnits()[0].x - ${from[0]}, playerUnits()[0].y - ${from[1]}) > 40`));
  assert.equal(a.run('units.filter(u => u.team === ENEMY).length'), 0);

  a.run('togglePause()'); // there is no pause: only this page's menu
  assert.match(a.run('dialog.innerHTML'), /Leave and lose/);
  const at = a.run('missionTime');
  await until('the battle goes on behind the menu', () => a.run('missionTime') > at + 0.5);
  a.press('resume');
  assert.equal(a.run('phase'), 'play');

  const third = await tab(a.location.hash);
  third.press('coop-join');
  await until('refused', () => /already begun/.test(third.run('dialog.innerHTML')));

  a.press('coop-leave');
  await until('b won', () => /Duel won/.test(b.run('dialog.innerHTML')));
  assert.match(b.run('dialog.innerHTML'), /They left the battle/);
  b.press('coop-lobby');
  await until('the lobby', () => /1 of 2 here/.test(b.run('dialog.innerHTML')));
  assert.equal(b.session['ironfall-campaign'] ?? null, null);
});

test('a duelist who drops out comes back to the same battle, reloaded or not', { skip }, async () => {
  const { a, b } = await fighting();
  order(b, `{ kind: 'move', ids: playerUnits().map(u => u.id), x: playerUnits()[0].x - 200, y: playerUnits()[0].y }`);
  await sleep(1000);
  a.run('realSocket = null; 1');
  network(a, true);
  a.run('coop.socket.close(); 1');
  await until('b is told', () => /Player 1 lost connection/.test(b.run('coopNote()')));
  b.run('coop.notice = null; 1'); // the news is over, the player still missing
  assert.match(b.run('coopNote()'), /Player 1 lost connection and loses in (55|60) s/);
  const at = a.run('missionTime');
  network(a, false);
  await until('back by itself', () => a.run(`!coop.watch.stale && coop.watch.views.length > 0 && missionTime > ${at} + 1`));
  assert.equal(a.run('playerUnits().length'), 4);

  const { session, location: { hash } } = b;
  b.close();
  const again = await tab(hash, { session });
  await until('reloaded', () => again.run(`!!coop?.room`) || (/coop-join/.test(again.run('dialog.innerHTML')) && again.press('coop-join'), false));
  await until('in the battle', () => again.run(`mode === 'duel' && phase === 'play' && playerUnits().length === 4`));
  assert.ok(again.run('missionTime') > at);
  assert.ok(again.run('localPlayer') === 1 && again.run('playerUnits().every(u => u.x > WORLD_W / 2)'), 'not on its own side');
});

test('a duel cannot outlive the server: both are back in its lobby', { skip }, async () => {
  const { a, b } = await fighting();
  server.kill('SIGKILL');
  await until('noticed', () => [a, b].every(p => p.run('coop.tries') > 0));
  await startServer();
  await until('the lobby', () => [a, b].every(p => p.run(`!!coop.room?.duel && coop.room.phase === 'lobby' && !coop.watch`)), 30000);
  a.press('coop-lobby');
  assert.match(a.run('dialog.innerHTML'), /Duel[\s\S]*2 of 2 here/);
});
