#!/usr/bin/env node
// Browser gate for tools/serve.js: a code change reloads an open page, with its battle intact.
//   node test/browser/reload.js   → RELOAD_OK. Serves a copy; the real files are not touched.
const fs = require('fs'), os = require('os'), path = require('path');
const { openBrowser, sleep } = require('./run');
const { createServer } = require('../../tools/serve');

(async () => {
  const root = path.join(__dirname, '../..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-reload-'));
  for (const f of ['index.html', 'style.css', 'js']) fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
  const server = createServer(dir, () => {});
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await openBrowser({ width: 390, height: 664 });
  const until = async (what, code) => {
    for (let i = 0; !await browser.evaluate(code).catch(() => false); i++) {
      if (i > 100) throw new Error(what + ' | ' + browser.errors.join('; '));
      await sleep(100);
    }
  };
  let failed = null;
  try {
    await browser.evaluate(`location.href = 'http://127.0.0.1:${server.address().port}/'`);
    await until('game did not load', `location.protocol === 'http:' && typeof units !== 'undefined' && phase !== undefined`);
    await browser.evaluate(`window.old = true; showBriefing(); document.querySelector('.start-button').click(); 1`);
    await until('battle did not run', `phase === 'play' && missionTime > 1`);
    await browser.evaluate(`playerUnits()[0].hp -= 1; camera.zoom = 1.3; 1`);
    const before = JSON.parse(await browser.evaluate(`JSON.stringify([missionTime, units.length, playerUnits()[0].hp])`));
    fs.appendFileSync(path.join(dir, 'js/config.js'), '\nvar RELOADED = true;\n');
    await until('page did not reload with the new code', `window.old === undefined && window.RELOADED && phase !== undefined`);
    await until('battle was lost', `phase === 'play' && missionTime >= ${before[0]} && units.length === ${before[1]} && playerUnits()[0].hp === ${before[2]} && camera.zoom === 1.3`);
    await sleep(1000); // and it still runs
    if (await browser.evaluate('missionTime') <= before[0] + 0.5) throw new Error('battle froze after the reload');
    if (browser.errors.length) throw new Error(browser.errors.join('; '));
  } catch (e) { failed = e; }
  await browser.close();
  server.closeAllConnections(); server.close();
  fs.rmSync(dir, { recursive: true });
  console.log(failed ? 'RELOAD_FAIL ' + failed.message : 'RELOAD_OK');
  process.exit(failed ? 1 : 0);
})();
