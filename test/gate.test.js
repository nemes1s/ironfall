// The door of the hosted co-op server (server/cloudflare/gate.mjs), attacked: what it refuses, what
// it passes on, and that the real Go server accepts exactly that. Needs Go for the last part.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http');
const { spawn, spawnSync } = require('child_process');
const { loadGame } = require('./harness');

const SITE = 'https://play.example', PASSWORD = 'correct horse battery';
const root = path.join(__dirname, '..');
let gate;
before(async () => { ({ gate } = await import('../server/cloudflare/gate.mjs')); });

const limiter = max => { const seen = {}; return { seen, limit: async ({ key }) => ({ success: (seen[key] = (seen[key] ?? 0) + 1) <= max }) }; };
const env = (more = {}) => ({ CREATOR_PASSWORD: PASSWORD, VISITS: limiter(1e9), JOINS: limiter(1e9), CREATES: limiter(1e9), ...more });
const ask = (url, { method = 'GET', body, ip = '203.0.113.9', ...headers } = {}, e = env()) =>
  gate(new Request(SITE + url, { method, body, headers: { 'cf-connecting-ip': ip, ...headers } }), e);
const passed = r => r instanceof Request;
const create = (more, e) => ask('/rooms', { method: 'POST', origin: SITE, body: PASSWORD, ...more }, e);
const join = (more, e) => ask('/ws', { origin: SITE, upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13', ...more }, e);

test('only the game, new rooms and the socket get through', async () => {
  for (const p of ['/', '/?debug', '/index.html', '/style.css', '/js/main.js', '/js/portable-math.js']) assert.ok(passed(await ask(p)), p);
  for (const p of ['/health', '/server/main.go', '/.git/config', '/.env', '/js/', '/js/../server/main.go', '/js/%2e%2e%2fmain.go', '/js/a.js.map', '//evil.example/', '/rooms', '/rooms/1', '/ws/', '/cdn', '/index.html/']) assert.equal((await ask(p)).status, 404, p);
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) assert.equal((await ask('/', { method })).status, 404, method);
});

test('a room needs the creator password', async () => {
  const ok = await create();
  assert.ok(passed(ok));
  assert.equal(await ok.text(), '', 'the password went on to the container');
  for (const body of ['', 'wrong', PASSWORD + ' ', PASSWORD.slice(0, -1), undefined]) assert.equal((await create({ body })).status, 401);
  assert.equal((await create({ body: 'x'.repeat(5000) })).status, 401);
});

test('no password set, or a short one, means no rooms at all', async () => {
  for (const CREATOR_PASSWORD of [undefined, '', 'short'])
    for (const body of ['', 'short', 'undefined']) assert.equal((await create({ body }, env({ CREATOR_PASSWORD }))).status, 503);
});

test('other sites cannot open rooms or sockets', async () => {
  for (const origin of ['https://evil.example', 'null', '', 'http://play.example', SITE + '.evil.example']) {
    assert.equal((await create({ origin })).status, 403, origin);
    assert.equal((await join({ origin })).status, 403, origin);
  }
  assert.equal((await ask('/ws', { origin: SITE })).status, 404, 'not a socket');
});

test('floods stop at the door, counted per address', async () => {
  const e = env({ CREATES: limiter(3), JOINS: limiter(3), VISITS: limiter(3) });
  for (const [go, blocked] of [[() => create({ body: 'guess' }, e), 401], [() => join({}, e)], [() => ask('/', {}, e)]]) {
    for (let i = 0; i < 3; i++) { const r = await go(); assert.ok(blocked ? r.status === blocked : passed(r)); }
    assert.equal((await go()).status, 429);
  }
  assert.equal((await create({}, e)).status, 429, 'the right password gets around the limit');
  assert.ok(passed(await create({ ip: '203.0.113.10' }, e)), 'another player is shut out');
  const six = env({ CREATES: limiter(1) }); // a home has 2^64 IPv6 addresses
  await create({ ip: '2001:db8:1:2::1' }, six);
  assert.equal((await create({ ip: '2001:db8:1:2:aaaa:bbbb:cccc:dddd' }, six)).status, 429);
  assert.ok(passed(await create({ ip: '2001:db8:1:3::1' }, six)));
});

test('only the headers the server needs go on, and nobody can pose as another address', async () => {
  const r = await join({ 'x-player-ip': '1.1.1.1', 'x-forwarded-for': '1.1.1.1', cookie: 'a=b', authorization: 'x' });
  assert.equal(r.headers.get('x-player-ip'), '203.0.113.9');
  for (const h of ['x-forwarded-for', 'cookie', 'authorization', 'cf-connecting-ip']) assert.equal(r.headers.get(h), null, h);
  assert.equal(new URL(r.url).host, 'ironfall.internal');
});

test('the menu asks for the password, and an open battle keeps the server awake', async () => {
  let given, beat, asked = 0;
  const g = loadGame({ globals: { COOP_BUILD: 'x', location: { hash: '', search: '', origin: SITE, pathname: '/', host: 'play.example', protocol: 'https:' }, history: { replaceState() {} },
    WebSocket: class { send() {} close() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout,
    setInterval: (f, ms) => { beat = f; assert.ok(ms <= 5 * 60000); }, clearInterval: () => { beat = null; },
    fetch: async (p, o) => { if (o.method === 'HEAD') { assert.ok(passed(await ask(p, { method: 'HEAD' }))); asked++; return; } given = o.body; return o.body === PASSWORD ? { ok: true, json: async () => ({ token: 'A'.repeat(22), seatKey: 'B'.repeat(22) }) } : { ok: false, status: 401 }; } } });
  g.run('showModeSelect()');
  await g.run('createCoop()');
  assert.match(g.run('dialog.innerHTML'), /type="password"/);
  assert.equal(g.run('coop'), null);
  await g.run(`createCoop('nope')`);
  assert.equal(given, 'nope');
  assert.match(g.run('dialog.innerHTML'), /not the password/);
  await g.run(`createCoop(${JSON.stringify(PASSWORD)})`);
  assert.ok(g.run('!!coop'));
  // the container is stopped 10 min after the last request, and an open socket may not count as one
  beat(); await new Promise(setImmediate);
  assert.equal(asked, 1);
  g.run('leaveCoop()'); beat();
  assert.equal(beat, null, 'left: the server may sleep');
  assert.equal(asked, 1);
});

test('nothing in the container setup opens a way in or out', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'server/cloudflare/wrangler.jsonc'), 'utf8').replace(/(^|\s)\/\/.*$/gm, ''));
  const [box] = config.containers, worker = fs.readFileSync(path.join(root, 'server/cloudflare/worker.mjs'), 'utf8');
  assert.equal(box.ssh.enabled, false);
  assert.match(worker, /getByName\('only'\)/); // rooms live in one server's memory
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.secrets.required, ['CREATOR_PASSWORD']);
  assert.match(worker, /enableInternet: false/);
  assert.match(worker, /env: { COOP_KEY: key }/); // or a crash would end running battles
  assert.doesNotMatch(worker, /interceptOutbound|enableInternet: true/);
  assert.doesNotMatch(worker, /inspect\(\)[^']*\.image/, 'a differently spelled image name once ended running battles');
  assert.match(fs.readFileSync(path.join(root, 'server/cloudflare/Dockerfile'), 'utf8'), /FROM scratch[^]*USER 65532/);
  // wrangler pipes the Dockerfile in, so only an ignore file in the project root counts
  assert.match(fs.readFileSync(path.join(root, '.dockerignore'), 'utf8'), /^\*$/m);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^\.dev\.vars\*$/m, 'a local password never reaches git');
});

// ---- Against the real server, as the container runs it ---------------------------------------
const skip = spawnSync('go', ['version']).status !== 0 && 'needs Go';
let server, dir, port;
before(async () => {
  if (skip) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-gate-'));
  assert.equal(spawnSync('go', ['build', '-o', path.join(dir, 'server'), '.'], { cwd: path.join(root, 'server') }).status, 0);
  port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  server = spawn(path.join(dir, 'server'), ['-root', root, '-addr', `127.0.0.1:${port}`, '-ip-header', 'X-Player-IP']);
  for (let i = 0; !await fetch(`http://127.0.0.1:${port}/`).then(r => r.ok, () => false); i++) { assert.ok(i < 100, 'server did not start'); await new Promise(d => setTimeout(d, 50)); }
});
after(() => { server?.kill(); if (dir) fs.rmSync(dir, { recursive: true }); });
const send = r => new Promise((done, fail) => {
  const q = http.request({ host: '127.0.0.1', port, method: r.method, path: new URL(r.url).pathname, headers: { host: 'ironfall.internal', ...Object.fromEntries(r.headers) } });
  q.on('response', async a => { let body = ''; for await (const d of a) body += d; done({ status: a.statusCode, headers: a.headers, body }); });
  q.on('upgrade', (a, socket) => { socket.destroy(); done({ status: a.statusCode }); });
  q.on('error', fail).end();
});

test('the real server takes what the door lets in', { skip }, async () => {
  assert.equal((await send(await join())).status, 101);
  const made = await send(await create());
  assert.equal(made.status, 200);
  assert.match(JSON.parse(made.body).token, /^[\w-]{22}$/);
  const page = await send(await ask('/'));
  const rules = page.headers['content-security-policy'];
  assert.match(rules, /default-src 'none'/);
  assert.match(rules, /frame-ancestors 'none'/);
  assert.doesNotMatch(rules.match(/script-src [^;]*/)[0], /unsafe|https?:|\*/);
  const inline = [...page.body.matchAll(/<script>([^]*?)<\/script>/g)].map(m => `'sha256-${require('crypto').createHash('sha256').update(m[1]).digest('base64')}'`);
  assert.equal(inline.length, 1);
  assert.ok(rules.includes(inline[0]), 'the build stamp is blocked by our own rules');
});
