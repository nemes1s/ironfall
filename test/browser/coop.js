#!/usr/bin/env node
// Browser gate for co-op: two real Chrome windows (a desktop and a phone size) meet through a
// link on the real server, the page on one address and the battles on another as when hosted, fight, drop out and come back, and their battles stay the same.
//   node test/browser/coop.js [folder for screenshots]   → COOP_OK. Needs Go.
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawn, spawnSync } = require('child_process');
const { openBrowser, sleep } = require('./run');
const { apart, openBattle } = require('./apart');

(async () => {
  const root = path.join(__dirname, '../..'), shots = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-coop-')), bin = path.join(dir, 'server');
  if (spawnSync('go', ['build', '-o', bin, '.'], { cwd: path.join(root, 'server'), stdio: 'inherit' }).status) process.exit(1);
  const port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  let log = '', failed = null, server;
  const serve = () => {
    server = spawn(bin, ['-root', root, '-addr', `127.0.0.1:${port}`], { env: { ...process.env, COOP_KEY: 'k'.repeat(32) } });
    server.stderr.on('data', d => { log += d; });
  };
  const crash = async () => { server.kill('SIGKILL'); await sleep(2500); serve(); };
  serve();
  const hosts = await apart(root, bin, port, dir);
  const [a, b] = await Promise.all([openBrowser({ width: 1280, height: 800 }), openBrowser({ width: 390, height: 664 })]);
  const until = async (what, page, code, tries = 200) => {
    for (let i = 0; !await page.evaluate(code).catch(() => false); i++) {
      if (i > tries) throw new Error(`timed out: ${what} | ${page.errors.join('; ')} | ${log}`);
      await sleep(100);
    }
  };
  const press = (page, action) => page.evaluate(`document.querySelector('[data-action="${action}"]').click(); 1`);
  const join = async (page, name) => {
    await until('the name screen', page, `!!document.querySelector('#coop-name')`);
    await page.evaluate(`document.querySelector('#coop-name').value = ${JSON.stringify(name)}; 1`);
    await press(page, 'coop-join');
  };
  const shot = async (page, name) => shots && page.shot(path.join(shots, name + '.png'));
  // Nothing in the open screen is wider than it, and every control is big enough for a finger.
  const fits = `(() => { const d = document.querySelector('#dialog'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button, select, .invite input')].every(b => b.getBoundingClientRect().height >= 40); })()`;
  const ready = `typeof coop !== 'undefined' && document.readyState === 'complete' && !!explored`;
  try {
    await a.evaluate(`location.href = '${hosts.url}'; 1`);
    await until('menu', a, `${ready} && !!document.querySelector('[data-action="coop-create"]')`);
    await shot(a, 'menu');
    await openBattle({ until, press }, a, 'coop-create', 'Ann');
    await until('lobby', a, `!!coop?.room && !!document.querySelector('.invite input')`);
    const link = await a.evaluate(`document.querySelector('.invite input').value`);
    await b.evaluate(`location.href = ${JSON.stringify(link)}; 1`);
    await until('the name screen', b, `${ready} && !!document.querySelector('#coop-name')`);
    if (!await b.evaluate(fits)) throw new Error('the name screen does not fit on a phone');
    if (await a.evaluate(`coop.room.players.length`) !== 1) throw new Error('opening the link took a place');
    await shot(b, 'join-phone');
    await join(b, 'Wolfgang Amadeus');
    await until('joined', b, `!!coop?.room`);
    await until('both here', a, `coop.room.players.length === 2`);
    await shot(a, 'lobby'); await shot(b, 'lobby-phone');
    for (const [page, name] of [[a, 'desktop'], [b, 'phone']]) if (!await page.evaluate(fits)) throw new Error('the lobby does not fit on a ' + name);
    await press(b, 'coop-ready');
    await until('ready', a, `!document.querySelector('[data-action="coop-start"]').disabled`);
    await press(a, 'coop-start');
    for (const p of [a, b]) await until('battle', p, `phase === 'play' && missionTime > 1`);
    const log2 = `window.seen = {}; { const send = WebSocket.prototype.send; WebSocket.prototype.send = function (t) { const m = JSON.parse(t); if (m.t === 'hash') seen[m.turn] = m.h; send.call(this, t); }; } 1`;
    await a.evaluate(log2); await b.evaluate(log2);
    await a.evaluate(`selected = new Set(myUnits().map(u => u.id)); giveOrder({ kind: 'move', ids: [...selected], x: 800, y: 1000 }); 1`);
    await b.evaluate(`giveOrder({ kind: 'move', ids: myUnits().map(u => u.id), x: 840, y: 1060 }); 1`);
    await until('orders everywhere', b, `playerUnits().every(u => u.order === 'move')`);
    await until('a snapshot and some hashes', a, `coop.turn > 105`);
    await b.evaluate(`window.old = true; location.reload(); 1`);
    await until('back after a reload', b, `!window.old && ${ready} && !!coop?.begun && coop.turn > 105 && coop.turns.length < 4`);
    await b.evaluate(log2);
    await until('powers ready', a, `myUnits().some(canUlt)`, 400);
    await a.evaluate(`selected = new Set([myUnits().find(u => u.type === 'lancer').id]); mouse.inside = true; mouse.x = 900; mouse.y = 300; armPower(); 1`);
    await sleep(400);
    await shot(a, 'battle'); await shot(b, 'battle-phone');
    if (!await a.evaluate(`aiming > 0 && !document.querySelector('#note').hidden`)) throw new Error('no prompt for an armed power');
    if (!await b.evaluate(`[...document.querySelectorAll('.cmd')].filter(c => c.offsetWidth).every(c => c.offsetWidth >= 40 && c.scrollWidth <= c.clientWidth)`)) throw new Error('order buttons too small on a phone');
    await until('more hashes', b, `Object.keys(seen).length >= 2`);
    await until('the same hashes', a, `coop.turn > ${await b.evaluate('coop.turn')}`);
    const [ha, hb] = [await a.evaluate('JSON.stringify(seen)'), await b.evaluate('JSON.stringify(seen)')].map(JSON.parse), both = Object.keys(hb).filter(t => t in ha);
    if (!both.length || both.some(t => ha[t] !== hb[t]) || /out of sync/.test(log)) throw new Error(`battles differ: ${JSON.stringify([ha, hb])} ${log}`);
    // The server dies and comes back: the browsers bring the battle back.
    const was = await a.evaluate('coop.turn');
    await crash();
    for (const p of [a, b]) await until('the battle after a crash', p, `coop.tries === 0 && coop.room.phase === 'battle' && overlay.hidden && phase === 'play' && coop.turn > ${was} + 20`);
    // The phone's line dies without a word: it says so, tries again, and gets back in.
    await b.evaluate(`window.Real = WebSocket; WebSocket = class { constructor() { this.readyState = 0; setTimeout(() => this.onclose?.(), 50); } close() {} }; coop.socket.onmessage = null; 1`);
    await until('the lost screen', b, `!overlay.hidden && /Connection lost/.test(document.querySelector('#dialog').textContent)`);
    await until('the other is told', a, `/Wolfgang Amadeus lost connection/.test(document.querySelector('#note').textContent)`);
    if (!await b.evaluate(fits)) throw new Error('the lost screen does not fit on a phone');
    if (await b.evaluate(`document.querySelector('#note').offsetWidth > 0`)) throw new Error('the strip covers the lost screen');
    await shot(b, 'lost-phone'); await shot(a, 'lost-other');
    await b.evaluate(`WebSocket = Real; 1`);
    await press(b, 'coop-retry');
    await until('back after a lost line', b, `overlay.hidden && phase === 'play' && coop.tries === 0 && coop.turns.length < 4`);
    // It leaves for good: asked first, then the other has all four mechs.
    await b.evaluate(`togglePause(); 1`);
    await until('paused', b, `phase === 'paused' && !!document.querySelector('[data-action="coop-quit"]')`);
    await press(b, 'coop-quit');
    if (!await b.evaluate(fits)) throw new Error('the leave question does not fit on a phone');
    await shot(b, 'leave-phone');
    await press(b, 'coop-leave');
    await until('all mechs', a, `phase === 'play' && myUnits().length === playerUnits().length`);
    await sleep(100);
    if (!await a.evaluate(`/Wolfgang Amadeus left the battle. You now command/.test(document.querySelector('#note').textContent)`)) throw new Error('nobody said the player left');
    await shot(a, 'left-other');
    if (a.errors.length || b.errors.length) throw new Error([...a.errors, ...b.errors].join('; '));
  } catch (e) { failed = e; }
  if (failed) { await shot(a, 'failed-a').catch(() => {}); await shot(b, 'failed-b').catch(() => {}); }
  await a.close(); await b.close();
  hosts.close(); server.kill();
  fs.rmSync(dir, { recursive: true });
  console.log(failed ? 'COOP_FAIL ' + failed.message : 'COOP_OK');
  process.exit(failed ? 1 : 0);
})();
