#!/usr/bin/env node
// Browser gate for duels: two real Chrome windows (a desktop and a phone size) meet through a link,
// walk toward each other out of opposite corners, and see each other only once they are near.
//   node test/browser/duel.js [folder for screenshots]   → DUEL_OK. Needs Go. About two minutes: a lance has to walk.
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawn, spawnSync } = require('child_process');
const { openBrowser, sleep } = require('./run');
const { apart, openBattle } = require('./apart');

(async () => {
  const root = path.join(__dirname, '../..'), shots = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-duel-')), bin = path.join(dir, 'server');
  if (spawnSync('go', ['build', '-o', bin, '.'], { cwd: path.join(root, 'server'), stdio: 'inherit' }).status) process.exit(1);
  const port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  let log = '', failed = null;
  const server = spawn(bin, ['-root', root, '-addr', `127.0.0.1:${port}`], { env: { ...process.env, COOP_KEY: 'k'.repeat(32) } });
  server.stderr.on('data', d => { log += d; });
  const hosts = await apart(root, bin, port, dir);
  const [a, b] = await Promise.all([openBrowser({ width: 1280, height: 800 }), openBrowser({ width: 390, height: 664 })]);
  const until = async (what, page, code, seconds = 20) => {
    for (const end = Date.now() + seconds * 1000; !await page.evaluate(code).catch(() => false);) {
      if (Date.now() > end) throw new Error(`timed out: ${what} | ${page.errors.join('; ')} | ${log}`);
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
  const fits = `(() => { const d = document.querySelector('#dialog'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button, select, .invite input')].every(b => b.getBoundingClientRect().height >= 40); })()`;
  const ready = `typeof coop !== 'undefined' && document.readyState === 'complete' && !!explored`;
  const foes = 'units.filter(u => u.team === ENEMY)';
  const meet = `giveOrder({ kind: 'move', ids: playerUnits().map(u => u.id), x: WORLD_W / 2, y: WORLD_H / 2 }); 1`;
  try {
    await a.evaluate(`location.href = '${hosts.url}'; 1`);
    await until('menu', a, `${ready} && !!document.querySelector('[data-action="duel-create"]')`);
    if (!await a.evaluate(fits)) throw new Error('the menu does not fit');
    await shot(a, 'duel-menu');
    await openBattle({ until, press }, a, 'duel-create', 'Ann');
    await until('lobby', a, `!!coop?.room?.duel && !!document.querySelector('.invite input')`);
    await b.evaluate(`location.href = ${JSON.stringify(await a.evaluate(`document.querySelector('.invite input').value`))}; 1`);
    await until('the page', b, ready);
    await join(b, 'Ben');
    await until('both here', a, `coop.room.players.length === 2`);
    await until('joined', b, `!!document.querySelector('[data-action="coop-ready"]')`);
    await shot(a, 'duel-lobby'); await shot(b, 'duel-lobby-phone');
    for (const [page, name] of [[a, 'desktop'], [b, 'phone']]) if (!await page.evaluate(fits)) throw new Error('the lobby does not fit on a ' + name);
    await press(b, 'coop-ready');
    await until('ready', a, `!document.querySelector('[data-action="coop-start"]').disabled`);
    await press(a, 'coop-start');
    for (const p of [a, b]) await until('battle', p, `mode === 'duel' && phase === 'play' && playerUnits().length === 4`);
    if (await a.evaluate(foes + '.length') || await b.evaluate(foes + '.length')) throw new Error('an enemy is in the page at the start');
    await a.evaluate(meet); await b.evaluate(meet);
    await sleep(3000);
    await shot(a, 'duel-start'); await shot(b, 'duel-start-phone');
    // How evenly the picture moves: the longest stretch without a new frame of the battle.
    await a.evaluate(`window.gaps = []; { let last = missionTime, at = performance.now(); const look = () => { if (missionTime !== last) { gaps.push(performance.now() - at); last = missionTime; at = performance.now(); } requestAnimationFrame(look); }; look(); } 1`);
    // What each page is told of enemies while they close in: never one on ground it does not see.
    for (const p of [a, b]) await p.evaluate(`window.dark = []; window.met = false; { const take = COOP_MESSAGES.view; COOP_MESSAGES.view = m => { take(m); const v = coop.watch?.views.at(-1); if (!v) return;
      const lit = u => [-1, 0, 1].some(y => [-1, 0, 1].some(x => v.fog[Math.floor(u.y / TILE) + y]?.[Math.floor(u.x / TILE) + x] === '2')); // it may have taken a step since the last look
      const foes = Object.values(v.units).filter(u => u.team === ENEMY); met ||= foes.length > 0;
      for (const u of foes) if (!lit(u)) dark.push([v.time, u.type]); if (!met && v.contacts && Object.keys(v.contacts).length) dark.push([v.time, 'marker']); }; } 1`);
    await until('radar finds something first', a, `duelHints?.squares.length > 0 && !met && ${foes}.length === 0`, 60);
    await a.evaluate(`{ const [x, y, size] = hintSquares()[0]; centerCameraAt(x + size / 2, y + size / 2); } 1`);
    await sleep(300);
    await shot(a, 'duel-radar'); await shot(b, 'duel-radar-phone');
    await until('they meet', a, `${foes}.length > 0`, 90);
    await a.evaluate(`centerCameraOn([${foes}[0].id]); 1`);
    await sleep(4000);
    await shot(a, 'duel-fight');
    await b.evaluate(`centerCameraOn([(${foes}[0] ?? playerUnits()[0]).id]); 1`);
    await sleep(500);
    await shot(b, 'duel-fight-phone');
    await until('someone is hurt', a, `units.some(u => u.body && u.hp < statsOf(u).maxHp)`, 40);
    const gaps = JSON.parse(await a.evaluate(`JSON.stringify(gaps.sort((x, y) => x - y))`)), late = gaps[Math.floor(gaps.length * 0.99)];
    console.log(`frames of the battle: ${gaps.length}, 99 % within ${late.toFixed(0)} ms, longest wait ${gaps.at(-1).toFixed(0)} ms`);
    if (late > 100) throw new Error('the battle stutters');
    for (const p of [a, b]) { const dark = await p.evaluate('JSON.stringify(dark.slice(0, 5))'); if (dark !== '[]' || !await p.evaluate('met')) throw new Error('told of enemies in the fog: ' + dark); }
    await b.evaluate(`togglePause(); 1`);
    await until('the menu', b, `phase === 'paused' && !!document.querySelector('[data-action="coop-leave"]')`);
    if (!await b.evaluate(fits)) throw new Error('the menu does not fit on a phone');
    await shot(b, 'duel-esc-phone');
    await press(b, 'coop-leave');
    await until('won', a, `/Duel won/.test(document.querySelector('#dialog').textContent)`);
    await shot(a, 'duel-won');
    if (a.errors.length || b.errors.length) throw new Error([...a.errors, ...b.errors].join('; '));
  } catch (e) { failed = e; }
  if (failed) { await shot(a, 'failed-a').catch(() => {}); await shot(b, 'failed-b').catch(() => {}); }
  await a.close(); await b.close();
  hosts.close(); server.kill();
  fs.rmSync(dir, { recursive: true });
  console.log(failed ? 'DUEL_FAIL ' + failed.message : 'DUEL_OK');
  process.exit(failed ? 1 : 0);
})();
