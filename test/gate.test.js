// The door of the hosted co-op server (server/cloudflare/gate.mjs), attacked: what it refuses, what
// it passes on, and that the real Go server accepts exactly that. Needs Go for the last part.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http');
const { spawn, spawnSync } = require('child_process');
const { loadGame } = require('./harness');

const SITE = 'https://play.example', BATTLES = 'https://battle.play.example', PASSWORD = 'correct horse battery', STATUS = 'only the owner knows';
const root = path.join(__dirname, '..');
let gate, readable;
before(async () => { ({ gate, readable } = await import('../server/cloudflare/gate.mjs')); });
const setup = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8').replace(/(^|\s)\/\/.*$/gm, ''));

const limiter = max => { const seen = {}; return { seen, limit: async ({ key }) => ({ success: (seen[key] = (seen[key] ?? 0) + 1) <= max }) }; };
const env = (more = {}) => ({ SITE, CREATOR_PASSWORD: PASSWORD, STATUS_PASSWORD: STATUS, JOINS: limiter(1e9), CREATES: limiter(1e9), ...more });
const ask = (url, { method = 'GET', body, ip = '203.0.113.9', ...headers } = {}, e = env()) =>
  gate(new Request(BATTLES + url, { method, body, headers: { 'cf-connecting-ip': ip, ...headers } }), e);
const passed = r => r instanceof Request;
const awake = (more, e) => ask('/awake', { method: 'POST', origin: SITE, ...more }, e);
const create = (more, e) => ask('/rooms', { method: 'POST', origin: SITE, body: PASSWORD, ...more }, e);
const join = (more, e) => ask('/ws', { origin: SITE, upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13', ...more }, e);

test('only new rooms, the socket and the keep-awake call get through', async () => {
  for (const go of [create, join, awake]) assert.ok(passed(await go()));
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

test('a room needs the creator password', async () => {
  const ok = await create();
  assert.ok(passed(ok));
  assert.equal(await ok.text(), '', 'the password went on to the container');
  for (const body of ['', 'wrong', PASSWORD + ' ', PASSWORD.slice(0, -1), undefined]) assert.equal((await create({ body })).status, 401);
  assert.equal((await create({ body: 'x'.repeat(5000) })).status, 401);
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
  for (const authorization of [basic(''), basic('wrong'), basic(STATUS + 'x'), basic(PASSWORD), 'Basic', 'Basic %%%', 'Basic ' + btoa(STATUS), 'Bearer ' + STATUS]) assert.equal((await ask('/status', { authorization })).status, 401, authorization);
  assert.equal((await ask('/status', { authorization: basic('short') }, env({ STATUS_PASSWORD: 'short' }))).status, 503);
  assert.equal((await ask('/status', { method: 'POST', authorization: basic(STATUS) })).status, 404);
  assert.equal((await ask('/status', { authorization: basic(PASSWORD) }, env({ STATUS_PASSWORD: undefined }))).status, 503, 'falls back to the password friends may have');
  assert.equal((await create({ body: STATUS })).status, 401);
  const e = env({ CREATES: limiter(2) });
  for (let i = 0; i < 2; i++) assert.equal((await ask('/status', { authorization: basic('guess') }, e)).status, 401);
  assert.equal((await ask('/status', { authorization: basic(STATUS) }, e)).status, 429);
  assert.ok(passed(await create({}, e)), 'looking at the status used up the tries for a battle');
});

test('no password set, or a short one, means no rooms at all', async () => {
  for (const CREATOR_PASSWORD of [undefined, '', 'short'])
    for (const body of ['', 'short', 'undefined']) assert.equal((await create({ body }, env({ CREATOR_PASSWORD }))).status, 503);
});

test('other sites cannot open rooms or sockets', async () => {
  for (const origin of ['https://evil.example', 'null', '', 'http://play.example', SITE + '.evil.example', BATTLES, 'undefined']) {
    assert.equal((await create({ origin })).status, 403, origin);
    assert.equal((await join({ origin })).status, 403, origin);
    assert.equal((await awake({ origin })).status, 403, origin);
    assert.equal((await create({ origin }, env({ SITE: undefined }))).status, 403, 'no site set: nobody gets in');
  }
  // only the game's page may read an answer, a refusal too, or it could not say the password was wrong
  assert.equal(readable(await create({ body: 'nope' }), env()).headers.get('access-control-allow-origin'), SITE);
  assert.equal(readable(new Response(null, { status: 204 }), env()).status, 204);
  assert.equal(readable(new Response('x'), env({ SITE: undefined })).headers.get('access-control-allow-origin'), null);
  assert.equal((await ask('/ws', { origin: SITE })).status, 404, 'not a socket');
});

test('floods stop at the door, counted per address', async () => {
  const e = env({ CREATES: limiter(3), JOINS: limiter(3) });
  for (const [go, blocked] of [[() => create({ body: 'guess' }, e), 401], [() => join({}, e)]]) {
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
  let socket;
  const g = loadGame({ globals: { COOP_BUILD: 'x', COOP_AT: BATTLES, location: { hash: '', search: '', origin: SITE, pathname: '/', host: 'play.example', protocol: 'https:' }, history: { replaceState() {} },
    WebSocket: class { constructor(url) { socket = url; } send() {} close() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setTimeout,
    setInterval: (f, ms) => { beat = f; assert.ok(ms <= 5 * 60000); }, clearInterval: () => { beat = null; },
    fetch: async (p, o) => { if (p !== BATTLES + '/rooms') { assert.ok(passed(await ask(p.slice(BATTLES.length), { method: o.method, origin: SITE }))); asked++; return; } given = o.body; return o.body === PASSWORD ? { ok: true, json: async () => ({ token: 'A'.repeat(22), seatKey: 'B'.repeat(22) }) } : { ok: false, status: 401 }; } } });
  g.run('showModeSelect()');
  await g.run('createCoop()');
  assert.match(g.run('dialog.innerHTML'), /type="password"/);
  assert.equal(g.run('coop'), null);
  await g.run(`createCoop('nope')`);
  assert.equal(given, 'nope');
  assert.match(g.run('dialog.innerHTML'), /not the password/);
  await g.run(`createCoop(${JSON.stringify(PASSWORD)})`);
  assert.ok(g.run('!!coop'));
  assert.equal(socket, 'wss://battle.play.example/ws');
  assert.match(g.run('coop.room = {}, coopLink()'), /^https:\/\/play\.example\/#coop=/, 'friends are sent to the game, not to the door');
  // the container is stopped 10 min after the last request, and an open socket may not count as one
  beat(); await new Promise(setImmediate);
  assert.equal(asked, 1);
  g.run('leaveCoop()'); beat();
  assert.equal(beat, null, 'left: the server may sleep');
  assert.equal(asked, 1);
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
  assert.deepEqual(config.vars, { SITE: 'https://iron-hunger.online', OPEN: 'no' });
  assert.deepEqual(config.secrets.required, ['CREATOR_PASSWORD', 'EMAIL_KEY']);
  assert.deepEqual(config.send_email, [{ name: 'EMAIL', allowed_sender_addresses: ['login@iron-hunger.online'] }]);
  assert.deepEqual(config.observability, setup('wrangler.jsonc').observability);
  const ci = fs.readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  for (const how of [/deploy --dry-run\b/, /deploy --dry-run -c wrangler\.world\.jsonc/, /deploy --secrets-file [^]*deploy -c wrangler\.world\.jsonc/, /d1 create iron-hunger --jurisdiction eu/]) assert.match(ci, how); // battles first: a page must find its build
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
  assert.deepEqual(config.secrets.required, ['CREATOR_PASSWORD', 'STATUS_PASSWORD']);
  assert.match(worker, /enableInternet: false/);
  assert.match(worker, /instance: \{ vcpu: 1, memoryMib: 512, diskMb: 2000 \}/); // memory is paid for while awake, used or not
  assert.match(worker, /env: { COOP_KEY: key }/); // or a crash would end running battles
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
  const made = await send(await create());
  assert.equal(made.status, 200);
  assert.match(JSON.parse(made.body).token, /^[\w-]{22}$/);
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
