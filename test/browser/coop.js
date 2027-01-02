#!/usr/bin/env node
// Browser gate for co-op: two real Chrome windows (a desktop and a phone size) sign in, meet through a link, the page
// on one address and the battles on another as when hosted, fight, drop out and come back, and their battles stay
// the same. A third, another device of the second player, takes the battle over and gives it back.
//   node test/browser/coop.js [folder for screenshots]   → COOP_OK. Needs Go and npm ci --prefix server/world.
const path = require('path');
const { openBrowser, sleep } = require('./run');
const { apart, signIn } = require('./apart');

(async () => {
  const shots = process.argv[2], hosts = await apart(), { go } = hosts;
  let failed = null;
  const crash = async () => { go.crash(); await sleep(2500); hosts.battles.container.running = false; }; // the next page to knock starts it again
  const [a, b, c] = await Promise.all([openBrowser({ width: 1280, height: 800 }), openBrowser({ width: 390, height: 664 }), openBrowser({ width: 1280, height: 800 })]);
  const until = async (what, page, code, tries = 200) => {
    for (let i = 0; !await page.evaluate(code).catch(() => false); i++) {
      if (i > tries) throw new Error(`timed out: ${what} | ${await page.evaluate(`document.querySelector('#dialog')?.textContent.slice(0, 300)`).catch(() => '')} | ${page.errors.join('; ')} | ${go.log}`);
      await sleep(100);
    }
  };
  const press = (page, action) => page.evaluate(`document.querySelector('[data-action="${action}"]').click(); 1`);
  const shot = async (page, name) => shots && page.shot(path.join(shots, name + '.png'));
  // Nothing in the open screen is wider than it, and every control is big enough for a finger.
  const fits = `(() => { const d = document.querySelector('#dialog'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button, select, .invite input')].every(b => b.getBoundingClientRect().height >= 40); })()`;
  const ready = `typeof coop !== 'undefined' && document.readyState === 'complete' && !!explored`;
  try {
    await a.evaluate(`location.href = '${hosts.url}'; 1`);
    await until('menu', a, `${ready} && !!document.querySelector('[data-action="coop-create"]')`);
    await shot(a, 'menu');
    await press(a, 'coop-create');
    const ann = await signIn({ until, press }, hosts, a, 'ann@mail.example');
    await until('lobby', a, `!!coop?.room && !!document.querySelector('.invite input')`);
    const link = await a.evaluate(`document.querySelector('.invite input').value`);
    await b.evaluate(`location.href = ${JSON.stringify(link)}; 1`);
    await until('the invite', b, `${ready} && !!document.querySelector('[data-action="coop-join"]')`);
    if (!await b.evaluate(fits)) throw new Error('the invite does not fit on a phone');
    await shot(b, 'join-phone');
    await press(b, 'coop-join');
    await until('asked to sign in', b, `/take an account/.test(document.querySelector('#dialog').textContent)`);
    if (!await b.evaluate(fits)) throw new Error('the way in does not fit on a phone');
    await shot(b, 'sign-in-phone');
    if (await a.evaluate(`coop.room.players.length`) !== 1) throw new Error('the link alone took a place');
    const ben = await signIn({ until, press }, hosts, b, 'ben@mail.example');
    await until('straight into the battle', b, `!!coop?.room`);
    await until('both here', a, `coop.room.players.length === 2 && coop.room.players[1].here`);
    if (!ann || !ben || await a.evaluate(`coop.room.players.map(p => p.name).join()`) !== ann + ',' + ben) throw new Error('not their callsigns');
    await a.evaluate(`{ const { room } = COOP_MESSAGES; COOP_MESSAGES.room = m => room({ ...m, players: m.players.map(p => (p.seat ? { ...p, name: 'Scarlet Harrier 77' } : p)) }); COOP_MESSAGES.room(coop.room); } 1`); // as long as one gets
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
    if (!both.length || both.some(t => ha[t] !== hb[t]) || /out of sync/.test(go.log)) throw new Error(`battles differ: ${JSON.stringify([ha, hb])} ${go.log}`);
    // The phone's player opens the game on another device: it goes on there, and the phone stays out.
    await c.evaluate(`location.href = '${hosts.url}#account'; 1`);
    await until('the page', c, ready);
    await signIn({ until, press }, hosts, c, 'ben@mail.example');
    await until('the account', c, `document.querySelector('#dialog h1')?.textContent === ${JSON.stringify(ben)}`);
    const before = await b.evaluate('coop.turn');
    await c.evaluate(`window.old = true; location.href = '${hosts.url}'; location.hash || location.reload(); 1`);
    await until('the battle on the other device', c, `!window.old && ${ready} && !!coop?.begun && phase === 'play' && coop.turn > ${before} && coop.turns.length < 4 && localPlayer === 1`);
    await until('the phone is told', b, `coop === null && /another window or on another device/.test(document.querySelector('#dialog').textContent) && !!document.querySelector('[data-action="coop-here"]')`);
    if (!await b.evaluate(fits)) throw new Error('the moved screen does not fit on a phone');
    await shot(b, 'moved-phone');
    const joins = hosts.battles.asks.length;
    await sleep(4000); // a lost line is tried again after 0.5, 1 and 2 s
    if (await b.evaluate(`coop !== null`) || hosts.battles.asks.length !== joins) throw new Error('the first window came back by itself');
    if (!await c.evaluate(`coop.tries === 0 && coop.room.phase === 'battle' && myUnits().length === 2`)) throw new Error('the second window lost the battle');
    await press(b, 'coop-here');
    await until('taken back', b, `!!coop?.begun && phase === 'play' && coop.turns.length < 4`);
    await until('the other device is told', c, `coop === null && !!document.querySelector('[data-action="coop-here"]')`);
    // The server dies and comes back: the browsers bring the battle back.
    if (hosts.battles.starts !== 1) throw new Error('expected one server start before the crash, got ' + hosts.battles.starts);
    const was = await a.evaluate('coop.turn');
    await crash();
    for (const p of [a, b]) await until('the battle after a crash', p, `coop.tries === 0 && coop.room.phase === 'battle' && overlay.hidden && phase === 'play' && coop.turn > ${was} + 20`);
    // The phone's line dies without a word: it says so, tries again, and gets back in.
    await b.evaluate(`window.Real = WebSocket; WebSocket = class { constructor() { this.readyState = 0; setTimeout(() => this.onclose?.(), 50); } close() {} }; coop.socket.onmessage = null; 1`);
    await until('the lost screen', b, `!overlay.hidden && /Connection lost/.test(document.querySelector('#dialog').textContent)`);
    await until('the other is told', a, `/Scarlet Harrier 77 lost connection/.test(document.querySelector('#note').textContent)`);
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
    if (!await a.evaluate(`/Scarlet Harrier 77 left the battle. You now command/.test(document.querySelector('#note').textContent)`)) throw new Error('nobody said the player left');
    await shot(a, 'left-other');
    // That was less than five minutes ago.
    await press(b, 'duel-create');
    await until('made to wait', b, `/The next battle can begin in [0-4]:\\d\\d/.test(document.querySelector('#dialog').textContent)`);
    if (hosts.battles.starts !== 2) throw new Error('expected one restart after the crash, got ' + (hosts.battles.starts - 1));
    const errors = [a, b, c].flatMap(p => p.errors);
    if (errors.length) throw new Error(errors.join('; '));
  } catch (e) { failed = e; }
  if (failed) { await shot(a, 'failed-a').catch(() => {}); await shot(b, 'failed-b').catch(() => {}); }
  await Promise.all([a, b, c].map(p => p.close()));
  hosts.close();
  console.log(failed ? 'COOP_FAIL ' + failed.message : 'COOP_OK');
  process.exit(failed ? 1 : 0);
})();
