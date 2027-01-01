// The hosted layout on this computer: the page on one address (the exported files and their headers), the
// battles on another, behind the real door (server/cloudflare/gate.mjs). Used by coop.js and duel.js.
const fs = require('fs'), http = require('http'), path = require('path');
const { spawnSync } = require('child_process');

const PASSWORD = 'a password for this test';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const open = server => new Promise(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`)));

// `port`: where the Go server listens. Returns the page's address and the way to stop both.
async function apart(root, bin, port, dir) {
  const { gate, readable } = await import('../../server/cloudflare/gate.mjs');
  const free = { limit: async () => ({ success: true }) }, env = { CREATOR_PASSWORD: PASSWORD, JOINS: free, CREATES: free };
  const knock = async q => { // what Cloudflare hands the Worker
    const body = []; for await (const d of q.method === 'POST' ? q : []) body.push(d);
    return gate(new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: q.headers, body: body.length ? Buffer.concat(body) : undefined }), env);
  };
  const inside = r => http.request({ host: '127.0.0.1', port, method: r.method, path: new URL(r.url).pathname, headers: { ...Object.fromEntries(r.headers), host: new URL(r.url).host } });
  const door = http.createServer(async (q, a) => {
    const r = await knock(q);
    const answer = readable(r instanceof Response ? r : await new Promise(done => inside(r)
      .on('response', async i => { const d = []; for await (const x of i) d.push(x); done(new Response(i.statusCode === 204 ? null : Buffer.concat(d), { status: i.statusCode, headers: { 'content-type': i.headers['content-type'] ?? 'text/plain' } })); })
      .on('error', () => done(new Response('starting, try again', { status: 503 }))).end()), env);
    a.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  });
  door.on('upgrade', async (q, socket, head) => {
    socket.on('error', () => {});
    const r = await knock(q);
    if (r instanceof Response) return socket.end(`HTTP/1.1 ${r.status} no\r\n\r\n`);
    inside(r).on('upgrade', (i, far, first) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${i.rawHeaders.map((h, n) => h + (n % 2 ? '\r\n' : ': ')).join('')}\r\n`);
      far.on('error', () => socket.destroy()).on('close', () => socket.destroy()); socket.on('close', () => far.destroy());
      if (first.length) socket.write(first);
      if (head.length) far.write(head);
      far.pipe(socket).pipe(far);
    }).on('response', () => socket.destroy()).on('error', () => socket.destroy()).end();
  });
  const battles = await open(door), site = path.join(dir, 'site');
  if (spawnSync(bin, ['-root', root, '-export', site, '-battles', battles], { stdio: 'inherit' }).status) throw new Error('no export');
  const headers = Object.fromEntries(fs.readFileSync(path.join(site, '_headers'), 'utf8').split('\n').filter(l => l.startsWith('  ')).map(l => l.trim().split(/: (.*)/)));
  const page = http.createServer((q, a) => {
    const file = path.join(site, path.normalize(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(file, (e, body) => (e ? a.writeHead(404) : a.writeHead(200, { ...headers, 'content-type': TYPES[path.extname(file)] + '; charset=utf-8' })).end(body));
  });
  env.SITE = await open(page);
  return { url: env.SITE + '/', battles, close() { for (const s of [page, door]) { s.closeAllConnections(); s.close(); } } };
}

// The creator's way in: the door asks for the password, next to the name.
const openBattle = async ({ until, press }, page, action, name) => {
  await press(page, action);
  await until('the password screen', page, `!!document.querySelector('#coop-password')`);
  await page.evaluate(`document.querySelector('#coop-name').value = ${JSON.stringify(name)}; document.querySelector('#coop-password').value = ${JSON.stringify(PASSWORD)}; 1`);
  await press(page, action);
};
module.exports = { apart, openBattle };
