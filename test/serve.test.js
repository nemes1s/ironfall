// The phone server (tools/serve.js): serves only the game, tells open pages when code changes,
// and only this computer can stop it. The battle surviving a reload: test/browser/reload.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { createServer } = require('../tools/serve');

// A copy, so the test never touches the real files.
async function served(t, onDown = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-serve-'));
  fs.mkdirSync(path.join(dir, 'js'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<html><head></head><body>game</body></html>');
  fs.writeFileSync(path.join(dir, 'style.css'), 'body {}');
  fs.writeFileSync(path.join(dir, 'js/main.js'), '1');
  fs.mkdirSync(path.join(dir, 'assets/portraits'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets/portraits/hale.png'), 'png');
  fs.mkdirSync(path.join(dir, 'assets/fonts'));
  for (const f of ['Saira-200.woff2', 'OFL.txt']) fs.writeFileSync(path.join(dir, 'assets/fonts', f), 'font');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'no');
  const server = createServer(dir, onDown);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true }); });
  return { dir, port: server.address().port, url: `http://127.0.0.1:${server.address().port}` };
}
// The raw path, which fetch would tidy up first.
const status = (port, path) => new Promise((done, fail) => http.get({ host: '127.0.0.1', port, path }, r => { r.resume(); done(r.statusCode); }).on('error', fail));

test('only the game files are served', async t => {
  const { port, url } = await served(t);
  for (const p of ['/', '/?debug', '/index.html', '/style.css', '/js/main.js', '/assets/portraits/hale.png', '/assets/fonts/Saira-200.woff2', '/assets/fonts/OFL.txt']) assert.equal(await status(port, p), 200, p);
  for (const p of ['/secret.txt', '/.git/config', '/js/../secret.txt', '/js/%2e%2e/secret.txt', '/js/missing.js', '/assets/../secret.txt', '/%']) assert.equal(await status(port, p), 404, p);
  assert.equal((await fetch(url + '/js/main.js')).headers.get('cache-control'), 'no-store');
});

test('an open page hears about a code change, and not before', async t => {
  const { dir, url } = await served(t);
  const loaded = JSON.parse((await (await fetch(url)).text()).match(/const loaded = ("[^"]*")/)[1]);
  const reader = (await fetch(url + '/__reload')).body.getReader();
  const next = async () => new TextDecoder().decode((await reader.read()).value).match(/data: (.*)/)[1];
  assert.equal(await next(), loaded, 'a fresh page was told to reload');
  fs.writeFileSync(path.join(dir, 'js/main.js'), '22');
  assert.notEqual(await next(), loaded);
  await reader.cancel();
});

test('the server stops only for the phone:down command', async t => {
  let downs = 0;
  const { url } = await served(t, () => downs++);
  assert.equal((await fetch(url + '/__down', { method: 'POST' })).status, 404, 'any web page could stop it');
  assert.equal(downs, 0);
  assert.equal((await fetch(url + '/__down', { method: 'POST', headers: { 'x-ironfall': '1' } })).status, 200);
  assert.equal(downs, 1);
});
