#!/usr/bin/env node
// Browser gate for co-op: two real Chrome windows (a desktop and a phone size) meet through a
// link on the real server, fight, drop out and come back, and their battles stay the same.
//   node test/browser/coop.js [folder for screenshots]   → COOP_OK. Needs Go.
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawn, spawnSync } = require('child_process');
const { openBrowser, sleep } = require('./run');

(async () => {
  const root = path.join(__dirname, '../..'), shots = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-coop-')), bin = path.join(dir, 'server');
  if (spawnSync('go', ['build', '-o', bin, '.'], { cwd: path.join(root, 'server'), stdio: 'inherit' }).status) process.exit(1);
  const port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  const server = spawn(bin, ['-root', root, '-addr', `127.0.0.1:${port}`]);
  let log = '', failed = null;
  server.stderr.on('data', d => { log += d; });
  const [a, b] = await Promise.all([openBrowser({ width: 1280, height: 800 }), openBrowser({ width: 390, height: 664 })]);
  const until = async (what, page, code, tries = 200) => {
    for (let i = 0; !await page.evaluate(code).catch(() => false); i++) {
      if (i > tries) throw new Error(`timed out: ${what} | ${page.errors.join('; ')} | ${log}`);
      await sleep(100);
    }
  };
  const press = (page, action) => page.evaluate(`document.querySelector('[data-action="${action}"]').click(); 1`);
  const shot = async (page, name) => shots && page.shot(path.join(shots, name + '.png'));
  // Nothing in the open screen is wider than it, and every control is big enough for a finger.
  const fits = `(() => { const d = document.querySelector('#dialog'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button, select, .invite input')].every(b => b.getBoundingClientRect().height >= 40); })()`;
  const ready = `typeof coop !== 'undefined' && document.readyState === 'complete' && !!explored`;
  try {
    await a.evaluate(`location.href = 'http://127.0.0.1:${port}/'; 1`);
    await until('menu', a, `${ready} && !!document.querySelector('[data-action="coop-create"]')`);
    await shot(a, 'menu');
    await press(a, 'coop-create');
    await until('lobby', a, `!!coop?.room && !!document.querySelector('.invite input')`);
    const link = await a.evaluate(`document.querySelector('.invite input').value`);
    await b.evaluate(`location.href = ${JSON.stringify(link)}; 1`);
    await until('joined', b, `${ready} && !!coop?.room`);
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
    if (a.errors.length || b.errors.length) throw new Error([...a.errors, ...b.errors].join('; '));
  } catch (e) { failed = e; }
  if (failed) { await shot(a, 'failed-a').catch(() => {}); await shot(b, 'failed-b').catch(() => {}); }
  await a.close(); await b.close();
  server.kill();
  fs.rmSync(dir, { recursive: true });
  console.log(failed ? 'COOP_FAIL ' + failed.message : 'COOP_OK');
  process.exit(failed ? 1 : 0);
})();
