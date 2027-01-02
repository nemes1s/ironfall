// The door of the hosted co-op server (server/cloudflare/gate.mjs), attacked: what it refuses, what
// it passes on, and that the real Go server accepts exactly that. Needs Go for the last part. Who gets a room
// and a seat at all: battles.test.js.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http');
const { spawn, spawnSync } = require('child_process');

const SITE = 'https://play.example', BATTLES = 'https://battle.play.example', ROOM = 'R'.repeat(22), STATUS = 'only the owner knows';
const root = path.join(__dirname, '..');
let gate;
before(async () => { ({ gate } = await import('../server/cloudflare/gate.mjs')); });
const setup = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8').replace(/(^|\s)\/\/.*$/gm, ''));

const limiter = max => { const seen = {}; return { seen, limit: async ({ key }) => ({ success: (seen[key] = (seen[key] ?? 0) + 1) <= max }) }; };
const env = (more = {}) => ({ SITE, STATUS_PASSWORD: STATUS, JOINS: limiter(1e9), GUESSES: limiter(1e9), ...more });
const ask = (url, { method = 'GET', body, ip = '203.0.113.9', ...headers } = {}, e = env()) =>
  gate(new Request(BATTLES + url, { method, body, headers: { 'cf-connecting-ip': ip, ...headers } }), e, async room => { e.asked = (e.asked ?? 0) + 1; return room === ROOM; });
const passed = r => r instanceof Request;
const awake = (more, e) => ask('/awake', { method: 'POST', origin: SITE, ...more }, e);
const join = (more, e, room = ROOM) => ask('/ws?room=' + room, { origin: SITE, upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13', ...more }, e);

test('only the socket of a room our page opened and the keep-awake call get through', async () => {
  for (const go of [join, awake]) assert.ok(passed(await go()));
  for (const room of ['', 'x', ROOM + 'x', 'constructor']) assert.equal((await join({}, env(), room)).status, 404, room);
  assert.equal((await ask('/ws', { origin: SITE, upgrade: 'websocket' })).status, 404, 'a socket for no room');
  // opening rooms and giving seats is not for anyone who can send a request
  for (const p of ['/rooms', '/seat', '/rooms?room=' + ROOM, '/seat?room=' + ROOM]) for (const body of ['', '{"t":"open","token":"x","name":"y"}']) assert.equal((await ask(p, { method: 'POST', origin: SITE, body })).status, 404, p);
  // the game itself is static files: a visitor must never wake the server
  for (const p of ['/style.css', '/js/main.js', '/awake', '/health', '/server/main.go', '/.git/config', '/.env', '/js/', '/js/../server/main.go', '/js/%2e%2e%2fmain.go', '/js/a.js.map', '//evil.example/', '/rooms', '/rooms/1', '/ws/', '/cdn', '/index.html/']) assert.equal((await ask(p)).status, 404, p);
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) assert.equal((await ask('/', { method })).status, 404, method);
});

test('whoever opens the front page here, or at the old address, is sent to the game', async () => {
  for (const p of ['/', '/index.html', '/?debug']) {
    const r = await ask(p);
    assert.equal(r.status, 302, p); // not a permanent one: browsers would keep it for good
    assert.equal(r.headers.get('location'), SITE + '/'); // the browser carries an invite's #coop=… over
  }
  assert.equal((await ask('/', {}, env({ SITE: BATTLES }))).status, 404, 'sent in circles');
  assert.equal((await ask('/', {}, env({ SITE: undefined }))).status, 404);
});

const basic = (password, user = 'me') => 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
test('the status page has its own password, and guesses are limited', async () => {
  const none = await ask('/status');
  assert.equal(none.status, 401);
  assert.match(none.headers.get('www-authenticate'), /^Basic /); // the browser asks
  const ok = await ask('/status', { authorization: basic(STATUS) });
  assert.ok(passed(ok));
  assert.equal(ok.headers.get('authorization'), null, 'the password went on to the container');
  assert.ok(passed(await ask('/status', { authorization: basic('pässword: with 16', 'a') }, env({ STATUS_PASSWORD: 'pässword: with 16' }))));
  for (const authorization of [basic(''), basic('wrong'), basic(STATUS + 'x'), basic('correct horse battery'), 'Basic', 'Basic %%%', 'Basic ' + btoa(STATUS), 'Bearer ' + STATUS]) assert.equal((await ask('/status', { authorization })).status, 401, authorization);
  assert.equal((await ask('/status', { authorization: basic('short') }, env({ STATUS_PASSWORD: 'short' }))).status, 503);
  assert.equal((await ask('/status', { method: 'POST', authorization: basic(STATUS) })).status, 404);
  for (const STATUS_PASSWORD of [undefined, '']) assert.equal((await ask('/status', { authorization: basic('undefined') }, env({ STATUS_PASSWORD }))).status, 503);
  const e = env({ GUESSES: limiter(2) });
  for (let i = 0; i < 2; i++) assert.equal((await ask('/status', { authorization: basic('guess') }, e)).status, 401);
  assert.equal((await ask('/status', { authorization: basic(STATUS) }, e)).status, 429);
  assert.ok(passed(await join({}, e)), 'looking at the status used up the tries for a battle');
});

test('other sites cannot open sockets', async () => {
  for (const origin of ['https://evil.example', 'null', '', 'http://play.example', SITE + '.evil.example', BATTLES, 'undefined']) {
    assert.equal((await join({ origin })).status, 403, origin);
    assert.equal((await awake({ origin })).status, 403, origin);
    assert.equal((await join({ origin }, env({ SITE: undefined }))).status, 403, 'no site set: nobody gets in');
  }
  assert.equal((await ask('/ws?room=' + ROOM, { origin: SITE })).status, 404, 'not a socket');
});

test('floods stop at the door, counted per address', async () => {
  const e = env({ JOINS: limiter(3) });
  for (let i = 0; i < 3; i++) assert.equal((await join({}, e, 'a guess')).status, 404);
  assert.equal((await join({}, e)).status, 429, 'the right room gets around the limit');
  assert.equal(e.asked, 3, 'a flood reaches the list of rooms');
  assert.ok(passed(await join({ ip: '203.0.113.10' }, e)), 'another player is shut out');
  const six = env({ JOINS: limiter(1) }); // a home has 2^64 IPv6 addresses
  await join({ ip: '2001:db8:1:2::1' }, six);
  assert.equal((await join({ ip: '2001:db8:1:2:aaaa:bbbb:cccc:dddd' }, six)).status, 429);
  assert.ok(passed(await join({ ip: '2001:db8:1:3::1' }, six)));
});

test('only the headers the server needs go on, and nobody can pose as another address', async () => {
  const r = await join({ 'x-player-ip': '1.1.1.1', 'x-forwarded-for': '1.1.1.1', cookie: 'a=b', authorization: 'x' });
  assert.equal(r.headers.get('x-player-ip'), '203.0.113.9');
  for (const h of ['x-forwarded-for', 'cookie', 'authorization', 'cf-connecting-ip']) assert.equal(r.headers.get(h), null, h);
  assert.equal(r.url, 'http://ironfall.internal/ws');
});

test('only a tested main is deployed, and only that job sees the secrets', () => {
  const ci = fs.readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8'), [tests, deploy] = ci.split(/^  deploy:$/m);
  assert.doesNotMatch(tests, /secrets\.\w|pull_request_target/);
  assert.match(deploy, /needs: \[smoke, server\]/);
  assert.match(deploy, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(deploy, /environment: production/);
});

test('the page is served apart from the battles, and told where they are', () => {
  const config = setup('wrangler.world.jsonc');
  assert.equal(config.name, 'world');
  assert.equal(config.assets.directory, './dist'); // the project itself is never published
  assert.match(config.build.command, / -export \.\.\/dist -battles https:\/\/battle\.iron-hunger\.online$/);
  assert.equal(config.workers_dev, false); // one address, or saves and passkeys would be split over two
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.assets.run_worker_first, ['/api/*']); // the game itself stays static files
  for (const k of ['containers', 'durable_objects']) assert.equal(config[k], undefined, k);
  assert.deepEqual(config.services, [{ binding: 'BATTLES', service: setup('wrangler.jsonc').name, entrypoint: 'Rooms' }]); // the one way to open a room
  assert.deepEqual(config.ratelimits.map(r => [r.name, r.simple.limit, r.simple.period]), [['KNOCKS', 60, 60], ['MAILS', 5, 60], ['OPENS', 5, 60]]);
  assert.deepEqual(config.vars, { SITE: 'https://iron-hunger.online', OPEN: 'no' });
  assert.deepEqual(config.secrets.required, ['CREATOR_PASSWORD', 'EMAIL_KEY']);
  assert.deepEqual(config.send_email, [{ name: 'EMAIL', allowed_sender_addresses: ['login@iron-hunger.online'] }]);
  assert.deepEqual(config.observability, setup('wrangler.jsonc').observability);
  const ci = fs.readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  for (const how of [/deploy --dry-run\b/, /deploy --dry-run -c wrangler\.world\.jsonc/, /deploy --secrets-file [^]*deploy -c wrangler\.world\.jsonc/, /d1 create iron-hunger --jurisdiction eu/]) assert.match(ci, how); // battles first: a page must find its build
});

test('the check after a deploy waits out the old version, and fails if it stays', async () => {
  const ci = fs.readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  const step = ci.match(/name: The live site [^]*?\n {8}run: \|.*\n((?: {10}.*\n?)+)/)[1].replace('seq 40', 'seq 5').replace('sleep 15', 'sleep 0.01');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-live-'));
  const page = build => `<head><script>window.COOP_BUILD = "${build}"; window.COOP_AT = "${battles}";</script>`;
  let site, battles, pages, rooms; // how often the old version still answers
  const live = http.createServer((q, a) => {
    const [code, body] = { '/': [200, page(pages-- > 0 ? 'old' : 'new')], '/b/': [302], '/b/awake': [403], '/api/me': [200, '{"callsign":null}'],
      '/api/room': [rooms > 0 ? 404 : 401], '/api/room/join': [401], '/api/battle': [401], '/api/new': [401], '/api/in': [403], '/api/code': [400, '{"error":"address"}'] }[q.url] ?? [404];
    if (q.url === '/api/room') rooms--;
    a.writeHead(code, code === 302 ? { location: site + '/' } : {}).end(body);
  });
  await new Promise(done => live.listen(0, '127.0.0.1', done));
  site = `http://127.0.0.1:${live.address().port}`; battles = site + '/b';
  fs.mkdirSync(path.join(cwd, 'dist')); fs.writeFileSync(path.join(cwd, 'dist/index.html'), page('new'));
  fs.symlinkSync(path.join(root, 'test'), path.join(cwd, 'test'));
  const run = (oldPages, oldRooms) => new Promise(done => { [pages, rooms] = [oldPages, oldRooms]; spawn('bash', ['-ec', step], { cwd, env: { ...process.env, SITE: site, BATTLES: battles } }).on('close', done); });
  try {
    assert.equal(await run(0, 0), 0, 'the new version is there at once');
    assert.equal(await run(0, 2), 0, 'the page is new, the accounts still answer as before');
    assert.equal(await run(3, 0), 0, 'the old page is still served');
    assert.ok(pages < 0, 'passed on the old page');
    assert.equal(await run(0, 1e9), 1, 'the old version stays');
  } finally { live.close(); fs.rmSync(cwd, { recursive: true }); }
});

test('nothing in the container setup opens a way in or out', () => {
  const config = setup('wrangler.jsonc');
  const [box] = config.containers, worker = fs.readFileSync(path.join(root, 'server/cloudflare/worker.mjs'), 'utf8');
  assert.equal(box.ssh.enabled, false);
  assert.match(worker, /getByName\('only'\)/); // rooms live in one server's memory
  assert.equal(config.name, 'ironfall'); // another name is another Worker: a new container and signing key
  assert.deepEqual(config.vars, { SITE: 'https://iron-hunger.online' });
  assert.equal(config.assets, undefined); // the page has an address of its own: a battle never shares one with an account
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.observability, { logs: { enabled: true, invocation_logs: false } }); // those keep each visitor's IP address for a week
  assert.deepEqual(config.secrets.required, ['STATUS_PASSWORD']);
  assert.deepEqual(config.ratelimits.map(r => [r.name, r.simple.limit, r.simple.period]), [['JOINS', 60, 60], ['GUESSES', 5, 60]]);
  for (const k of ['services', 'd1_databases', 'send_email']) assert.equal(config[k], undefined, k); // it calls nobody
  assert.doesNotMatch(worker + fs.readFileSync(path.join(root, 'server/cloudflare/gate.mjs'), 'utf8'), /CREATOR_PASSWORD|cookie/i);
  assert.match(worker, /enableInternet: false/);
  assert.match(worker, /instance: \{ vcpu: 1, memoryMib: 512, diskMb: 2000 \}/); // memory is paid for while awake, used or not
  assert.match(worker, /env: { COOP_KEY: await this\.key\(\), COOP_GIVEN: /); // or a crash would end running battles
  assert.doesNotMatch(worker, /interceptOutbound|enableInternet: true/);
  assert.doesNotMatch(worker, /inspect\(\)[^']*\.image/, 'a differently spelled image name once ended running battles');
  assert.match(fs.readFileSync(path.join(root, 'server/cloudflare/Dockerfile'), 'utf8'), /FROM gcr\.io\/distroless\/nodejs22-debian12:nonroot\n[^]*USER 65532/);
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
  assert.equal((await send(await awake())).status, 204);
  const page = await send(new Request('http://ironfall.internal/'));
  const rules = page.headers['content-security-policy'];
  // what Cloudflare serves as static files is this same page, with the same rules, and nothing else
  const site = path.join(dir, 'site');
  assert.equal(spawnSync(path.join(dir, 'server'), ['-root', root, '-export', site]).status, 0);
  const read = f => fs.readFileSync(path.join(site, f), 'utf8');
  assert.equal(read('index.html'), page.body);
  assert.ok(read('_headers').includes(`  Content-Security-Policy: ${rules}\n`));
  assert.deepEqual(fs.readdirSync(site).sort(), ['_headers', 'assets', 'index.html', 'js', 'style.css']);
  assert.deepEqual(fs.readdirSync(path.join(site, 'js')), fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')));
  assert.ok(fs.readFileSync(path.join(site, 'assets/portraits/hale.png')).equals(fs.readFileSync(path.join(root, 'assets/portraits/hale.png'))));
  assert.match(rules, /default-src 'none'/);
  // Nobody else hears of a visit: not in the rules, not in the page, and the fonts are our own files, licence with them.
  assert.doesNotMatch(rules, /https?:/);
  assert.doesNotMatch(page.body + read('style.css'), /(src|href)="(https?:)?\/\/|url\(["']?(https?:)?\/\//);
  const fonts = [...read('style.css').matchAll(/url\("(assets\/fonts\/[^"]+)"\)/g)].map(m => m[1]);
  assert.equal(fonts.length, 4);
  for (const f of [...fonts, 'assets/fonts/OFL.txt']) {
    const own = await fetch(`http://127.0.0.1:${port}/${f}`), bytes = fs.readFileSync(path.join(root, f));
    assert.equal(own.status, 200, f);
    assert.ok(Buffer.from(await own.arrayBuffer()).equals(bytes) && fs.readFileSync(path.join(site, f)).equals(bytes), f);
  }
  assert.match(rules, /frame-ancestors 'none'/);
  assert.doesNotMatch(rules.match(/script-src [^;]*/)[0], /unsafe|https?:|\*/);
  const inline = [...page.body.matchAll(/<script>([^]*?)<\/script>/g)].map(m => `'sha256-${require('crypto').createHash('sha256').update(m[1]).digest('base64')}'`);
  assert.equal(inline.length, 1);
  const inline0 = page.body.match(/<script>([^]*?)<\/script>/)[1];
  assert.ok(rules.includes(inline[0]), 'the build stamp is blocked by our own rules');
  // for an address of its own, the page differs only in being told, and allowed, where the battles are
  assert.equal(spawnSync(path.join(dir, 'server'), ['-root', root, '-export', site, '-battles', BATTLES]).status, 0);
  const told = read('index.html').match(/<script>([^]*?)<\/script>/)[1];
  assert.equal(told, inline0 + ` window.COOP_AT = "${BATTLES}";`);
  assert.equal(read('index.html').replace(told, inline0), page.body);
  const hash = s => require('crypto').createHash('sha256').update(s).digest('base64');
  assert.ok(read('_headers').includes(rules.replace(hash(inline0), hash(told)).replace("connect-src 'self'", `connect-src 'self' ${BATTLES} wss://battle.play.example`)));
});
