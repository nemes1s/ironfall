// The hosted layout on this computer, for real Chromes: the page on one address (the exported files and their
// headers) with the accounts (server/world/api.mjs), the battles on another behind the real door. Used by coop.js
// and duel.js. Needs Go and npm ci --prefix server/world.
const fs = require('fs'), http = require('http'), path = require('path');
const { spawnSync } = require('child_process');
const { root } = require('../harness');
const { database, goServer, battleWorker, limiter } = require('../hosted');

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const listen = (server, host) => new Promise(done => server.listen(0, '127.0.0.1', () => done(`http://${host}:${server.address().port}`)));

async function apart() {
  const { api } = await import('../../server/world/api.mjs'), go = await goServer(), battles = await battleWorker(go, {}), mails = [];
  const env = { DB: database().DB, OPEN: 'yes', EMAIL_KEY: 'k'.repeat(32), EMAIL: { send: async m => { mails.push(m); } }, KNOCKS: limiter(1e9), MAILS: limiter(1e9), OPENS: limiter(1e9), BATTLES: battles.BATTLES };
  const asked = async q => { // what Cloudflare hands a Worker
    const body = []; for await (const d of q.method === 'POST' ? q : []) body.push(d);
    return new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: { ...q.headers, 'cf-connecting-ip': '203.0.113.9' }, body: body.length ? Buffer.concat(body) : undefined });
  };
  const give = async (a, r) => { a.writeHead(r.status, Object.fromEntries(r.headers)); a.end(Buffer.from(await r.arrayBuffer())); };
  const door = http.createServer(async (q, a) => give(a, await battles.fetch(await asked(q))));
  door.on('upgrade', async (q, socket, head) => {
    socket.on('error', () => {});
    const r = await battles.door(await asked(q)).catch(() => null); // the server is down
    if (!r) return socket.destroy();
    if (r instanceof Response) return socket.end(`HTTP/1.1 ${r.status} no\r\n\r\n`);
    http.request({ host: '127.0.0.1', port: go.port, path: new URL(r.url).pathname, headers: { ...Object.fromEntries(r.headers), host: new URL(r.url).host } }).on('upgrade', (i, far, first) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${i.rawHeaders.map((h, n) => h + (n % 2 ? '\r\n' : ': ')).join('')}\r\n`);
      far.on('error', () => socket.destroy()).on('close', () => socket.destroy()); socket.on('close', () => far.destroy());
      if (first.length) socket.write(first);
      if (head.length) far.write(head);
      far.pipe(socket).pipe(far);
    }).on('response', () => socket.destroy()).on('error', () => socket.destroy()).end();
  });
  const at = await listen(door, '127.0.0.1'), site = path.join(go.dir, 'site');
  if (spawnSync(go.bin, ['-root', root, '-export', site, '-battles', at], { stdio: 'inherit' }).status) throw new Error('no export');
  const headers = Object.fromEntries(fs.readFileSync(path.join(site, '_headers'), 'utf8').split('\n').filter(l => l.startsWith('  ')).map(l => l.trim().split(/: (.*)/)));
  const page = http.createServer(async (q, a) => {
    if (q.url.startsWith('/api/')) return give(a, await api(await asked(q), env));
    const file = path.join(site, path.normalize(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(file, (e, body) => (e ? a.writeHead(404) : a.writeHead(200, { ...headers, 'content-type': TYPES[path.extname(file)] + '; charset=utf-8' })).end(body));
  });
  env.SITE = battles.env.SITE = await listen(page, 'localhost'); // by name: a login cookie needs https or localhost
  return { url: env.SITE + '/', go, battles, mails, close() { for (const s of [page, door]) { s.closeAllConnections(); s.close(); } go.close(); } };
}

// From the screen that asks to sign in, with a code by email. Gives the callsign of a new account.
async function signIn({ until, press }, hosts, page, email) {
  const type = (id, text) => page.evaluate(`document.querySelector('#${id}').value = ${JSON.stringify(text)}; 1`);
  await until('the way in', page, `!!document.querySelector('[data-action="account-mail"]')`);
  await press(page, 'account-mail');
  await until('the email screen', page, `!!document.querySelector('#account-email')`);
  await type('account-email', email);
  const sent = hosts.mails.length;
  await press(page, 'account-mail-send');
  await until('the code screen', page, `!!document.querySelector('#account-code')`);
  await type('account-code', /\b\d{6}\b/.exec(hosts.mails[sent].text)[0]);
  await press(page, 'account-code');
  await until('in', page, `!document.querySelector('#account-code')`);
  const callsign = await page.evaluate(`document.querySelector('[data-action="account-make"]')?.dataset.name ?? ''`);
  if (callsign) await press(page, 'account-make');
  return callsign;
}
module.exports = { apart, signIn };
