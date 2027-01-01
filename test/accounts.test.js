// The accounts API (server/world/api.mjs) on a real SQLite with our own tables, used as a browser would
// and attacked. The passkey is a software one that can misbehave. In a real browser: test/browser/account.js.
// Needs: npm ci --prefix server/world
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const world = path.join(__dirname, '../server/world'), SITE = 'https://play.example', PASSWORD = 'correct horse battery';
const skip = !fs.existsSync(path.join(world, 'node_modules')) && 'needs: npm ci --prefix server/world';
let api, sweep, db, env;
before(async () => { if (!skip) ({ api, sweep } = await import('../server/world/api.mjs')); });

// The few calls of Cloudflare's D1 we use, over Node's SQLite.
function d1(sqlite) {
  const prepare = sql => { const s = sqlite.prepare(sql); let args = []; const q = {
    bind: (...a) => { args = a; return q; }, first: async () => s.get(...args) ?? null, all: async () => ({ results: s.all(...args) }), run: async () => s.run(...args), now: () => s.run(...args) }; return q; };
  return { prepare, async batch(list) { sqlite.exec('BEGIN'); try { for (const q of list) q.now(); sqlite.exec('COMMIT'); } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
}
beforeEach(() => {
  if (skip) return;
  db = new (require('node:sqlite').DatabaseSync)(':memory:');
  for (const f of fs.readdirSync(path.join(world, 'migrations')).sort()) db.exec(fs.readFileSync(path.join(world, 'migrations', f), 'utf8'));
  env = { SITE, CREATOR_PASSWORD: PASSWORD, DB: d1(db), KNOCKS: { limit: async () => ({ success: true }) } };
});
const rows = table => db.prepare(`SELECT * FROM ${table}`).all().map(r => ({ ...r }));
const everything = () => JSON.stringify(['players', 'passkeys', 'sessions', 'challenges'].map(rows));

// A browser: keeps its cookie, and says where it is.
function browser(origin = SITE) {
  const b = { cookie: '', set: '', async ask(what, body, headers = {}) {
    const r = await api(new Request(`${SITE}/api/${what}`, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'cf-connecting-ip': '203.0.113.9', ...(b.cookie && { cookie: b.cookie }), ...(body !== undefined && { origin }), ...headers } }), env);
    b.set = r.headers.get('set-cookie') ?? '';
    if (b.set) b.cookie = /Max-Age=0/.test(b.set) ? '' : b.set.split(';')[0];
    return { status: r.status, headers: r.headers, ...(await r.json()) };
  } };
  return b;
}
const b64 = x => Buffer.from(x).toString('base64url'), sha = x => crypto.createHash('sha256').update(x).digest();
// A passkey in software. `lie` changes what it signs.
function passkey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), { x, y } = publicKey.export({ format: 'jwk' });
  const id = crypto.randomBytes(16), key = { id: b64(id), count: 0 };
  const cose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), Buffer.from(x, 'base64url'), Buffer.from('225820', 'hex'), Buffer.from(y, 'base64url')]);
  const said = (type, challenge, lie) => Buffer.from(JSON.stringify({ type, challenge: lie.challenge ?? challenge, origin: lie.origin ?? SITE, crossOrigin: false }));
  const data = (flags, lie, more = Buffer.alloc(0)) => { const n = Buffer.alloc(4); n.writeUInt32BE(lie.count ?? ++key.count); return Buffer.concat([sha(lie.site ?? 'play.example'), Buffer.from([lie.unverified ? flags & ~4 : flags]), n, more]); };
  key.make = (o, lie = {}) => {
    key.user = o.user.id;
    const auth = data(0x45, lie, Buffer.concat([Buffer.alloc(16), Buffer.from([0, 16]), id, cose]));
    const object = Buffer.concat([Buffer.from('a363666d74646e6f6e656761747453746d74a068617574684461746158', 'hex'), Buffer.from([auth.length]), auth]);
    return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64(said('webauthn.create', o.challenge, lie)), attestationObject: b64(object) } };
  };
  key.sign = (o, lie = {}) => {
    const client = said('webauthn.get', o.challenge, lie), auth = data(0x05, lie);
    return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64(client), authenticatorData: b64(auth), userHandle: lie.user ?? key.user,
      signature: b64(crypto.sign('sha256', Buffer.concat([auth, sha(client)]), lie.key ?? privateKey)) } };
  };
  key.privateKey = privateKey;
  return key;
}
async function join(b = browser(), key = passkey(), { stay, lie } = {}) {
  const { names } = await b.ask('names'), callsign = names[0];
  const o = await b.ask('new', { callsign, password: PASSWORD });
  assert.equal(o.status, 200, o.error);
  return { b, key, callsign, done: await b.ask('new/done', { response: key.make(o, lie), stay }) };
}
const enter = async (b, key, lie) => b.ask('in/done', { response: key.sign(await b.ask('in', {}), lie) });
const t = (name, f) => test(name, { skip }, f);

t('a new player picks a callsign, makes a passkey, and comes back with it', async () => {
  const { b, key, callsign, done } = await join();
  assert.equal(done.status, 200, done.error);
  assert.equal((await b.ask('me')).callsign, callsign);
  assert.equal((await b.ask('out', {})).status, 200);
  assert.equal((await b.ask('me')).callsign, null);
  const again = browser();
  assert.equal((await enter(again, key)).callsign, callsign);
  assert.deepEqual(await again.ask('me').then(({ callsign: c, passkeys, recent }) => [c, passkeys, recent]), [callsign, 1, true]);
  assert.equal(rows('passkeys')[0].counter, key.count);
  assert.equal(rows('challenges').length, 0);
});

t('callsigns are ours: nobody can type a name', async () => {
  const b = browser(), { names, closed } = await b.ask('names');
  assert.equal(new Set(names).size, 3);
  assert.equal(closed, true);
  for (const callsign of ['Jan Jansen', names[0] + ' ', names[0].toLowerCase(), names[0].replace(/\d+/, '7'), names[0].replace(/\d+/, '100'), '', null, 7, {}, [names[0]]]) assert.equal((await b.ask('new', { callsign, password: PASSWORD })).status, 400, JSON.stringify(callsign));
  const { callsign } = await join();
  assert.equal((await b.ask('new', { callsign, password: PASSWORD })).status, 409);
  // two at once want the same one: the second is told, and nothing half-made stays
  const [x, y] = [browser(), browser()], free = (await x.ask('names')).names[0], [kx, ky] = [passkey(), passkey()];
  const [ox, oy] = [await x.ask('new', { callsign: free, password: PASSWORD }), await y.ask('new', { callsign: free, password: PASSWORD })];
  assert.equal((await x.ask('new/done', { response: kx.make(ox) })).status, 200);
  assert.equal((await y.ask('new/done', { response: ky.make(oy) })).status, 409);
  assert.equal(rows('players').length, 2); assert.equal(rows('passkeys').length, 2);
});

t('until the world opens, a new account needs the creator password; signing in does not', async () => {
  const b = browser(), { names: [callsign] } = await b.ask('names');
  for (const password of [undefined, '', 'nope', PASSWORD + ' ', null, [PASSWORD]]) assert.equal((await b.ask('new', { callsign, password })).status, 401);
  for (const CREATOR_PASSWORD of [undefined, '', 'short']) { env.CREATOR_PASSWORD = CREATOR_PASSWORD; assert.equal((await b.ask('new', { callsign, password: CREATOR_PASSWORD })).status, 401, 'a missing password lets everyone in'); }
  env.OPEN = 'yes';
  assert.equal((await b.ask('names')).closed, false);
  assert.equal((await b.ask('new', { callsign })).status, 200);
});

t('the cookie opens one account, is unreadable to scripts, and is not in the database', async () => {
  const { b } = await join();
  assert.match(b.set, /^__Host-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict$/); // ends with the browser
  const token = b.cookie.split('=')[1];
  assert.ok(!everything().includes(token));
  assert.ok(rows('sessions')[0].expires <= Date.now() + 864e5);
  const stays = (await join(browser(), passkey(), { stay: true })).b;
  assert.match(stays.set, /; Max-Age=2592000$/);
  for (const cookie of ['', '__Host-session=', `__Host-session=${'A'.repeat(43)}`, `session=${token}`, `x__Host-session=${token}`, `__Host-session=${rows('sessions')[0].hash}`]) { const x = browser(); x.cookie = cookie; assert.equal((await x.ask('me')).callsign, null, cookie); }
  db.exec('UPDATE sessions SET expires = 1');
  assert.equal((await b.ask('me')).callsign, null);
});

t('a passkey answer counts only if it is for us, now, once, and by its owner', async () => {
  for (const lie of [{ origin: 'https://evil.example' }, { origin: 'https://battle.play.example' }, { site: 'evil.example' }, { unverified: true }, { challenge: b64(crypto.randomBytes(32)) }]) {
    assert.equal((await join(browser(), passkey(), { lie })).done.status, 400, JSON.stringify(lie));
    assert.equal(rows('players').length + rows('sessions').length, 0);
  }
  const { key } = await join(), other = (await join()).key;
  for (const lie of [{ origin: 'https://evil.example' }, { site: 'evil.example' }, { unverified: true }, { challenge: b64(crypto.randomBytes(32)) }, { key: other.privateKey }, { user: other.user }, { count: 1 }]) assert.equal((await enter(browser(), key, lie)).status, 400, JSON.stringify(Object.keys(lie)));
  assert.equal((await enter(browser(), passkey())).status, 400, 'an unknown passkey');
  const b = browser(), signed = key.sign(await b.ask('in', {}));
  assert.equal((await b.ask('in/done', { response: signed })).status, 200);
  assert.equal((await browser().ask('in/done', { response: signed })).status, 400, 'the same answer twice');
  const late = await b.ask('in', {});
  db.exec('UPDATE challenges SET expires = 1');
  assert.equal((await b.ask('in/done', { response: key.sign(late) })).status, 400, 'too late');
  // a question for a new account does not sign anyone in, nor the other way round
  const mixed = browser(), o = await mixed.ask('new', { callsign: (await mixed.ask('names')).names[0], password: PASSWORD });
  assert.equal((await mixed.ask('in/done', { response: key.sign(o) })).status, 400);
  for (const response of [undefined, null, 7, 'x', {}, { response: {} }, { id: key.id, response: { clientDataJSON: '%%%' } }]) for (const what of ['in/done', 'new/done']) assert.equal((await b.ask(what, { response })).status, 400, JSON.stringify(response));
});

t('a second passkey opens the same account; a stranger cannot add one', async () => {
  const { b, key, callsign } = await join(), second = passkey();
  const o = await b.ask('new', {});
  assert.deepEqual(o.excludeCredentials.map(c => c.id), [key.id]);
  const answer = second.make(o);
  assert.equal((await browser().ask('new/done', { response: answer })).status, 401, 'added by someone not signed in');
  const thief = (await join()).b, o2 = await b.ask('new', {});
  assert.equal((await thief.ask('new/done', { response: second.make(o2) })).status, 401, 'added by another player');
  assert.equal((await b.ask('new/done', { response: second.make(await b.ask('new', {})) })).status, 200);
  assert.equal((await enter(browser(), second)).callsign, callsign);
  assert.equal((await b.ask('me')).passkeys, 2);
});

t('what cannot be undone asks for a sign-in of the last ten minutes', async () => {
  const { b, key } = await join();
  db.exec(`UPDATE sessions SET signed_in = ${Date.now() - 11 * 60e3}`);
  assert.equal((await b.ask('me')).recent, false);
  for (const what of ['new', 'export', 'delete']) assert.deepEqual(await b.ask(what, {}).then(r => [r.status, r.error]), [401, 'again'], what);
  assert.equal(rows('players').length, 1);
  await enter(b, key);
  assert.equal(rows('sessions').length, 1, 'the old session stayed open');
  assert.equal((await b.ask('export', {})).status, 200);
  for (const what of ['export', 'delete']) assert.equal((await browser().ask(what, {})).status, 401, what);
});

t('the download holds all we keep of the player, and nothing of others', async () => {
  const { b, key, callsign } = await join(), other = await join();
  const { status, headers, ...data } = await b.ask('export', {});
  const me = rows('players').find(p => p.callsign === callsign);
  assert.deepEqual(data.player, me);
  assert.deepEqual(data.passkeys, rows('passkeys').filter(p => p.player === me.id));
  assert.equal(data.sessions.length, 1);
  assert.equal(data.passkeys[0].id, key.id);
  assert.ok(!JSON.stringify(data).includes(other.key.id) && !JSON.stringify(data).includes(other.callsign));
  // a table added later must be thought of here, and in the delete
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%player%' ORDER BY 1`).all().map(r => r.name);
  assert.deepEqual(tables, ['challenges', 'deletions', 'passkeys', 'players', 'sessions']);
});

t('a deleted account is gone from every table at once; only its random number is noted', async () => {
  const { b, key, callsign } = await join(), other = await join(), id = rows('players').find(p => p.callsign === callsign).id;
  await b.ask('new', {}); // an open question names the player too
  assert.ok(everything().includes(id));
  assert.equal((await b.ask('delete', {})).status, 200);
  assert.match(b.set, /^__Host-session=; .*Max-Age=0/);
  for (const trace of [id, callsign, key.id]) assert.ok(!everything().includes(trace), trace);
  assert.deepEqual(rows('deletions').map(d => [d.player, d.what]), [[id, 'account']]);
  assert.equal((await enter(browser(), key)).status, 400);
  assert.equal((await other.b.ask('me')).callsign, other.callsign);
});

t('the hourly job drops what has run out, and accounts unused for two years', async () => {
  const day = back => new Date(Date.now() - back * 864e5).toISOString().slice(0, 10);
  const { b, callsign } = await join(), old = await join();
  db.exec(`UPDATE players SET seen = '${day(729)}' WHERE callsign = '${callsign}'`);
  db.exec(`UPDATE players SET seen = '${day(735)}' WHERE callsign = '${old.callsign}'`);
  db.exec(`INSERT INTO deletions VALUES ('long ago', 'account', '${day(32)}'), ('lately', 'account', '${day(30)}')`);
  await b.ask('in', {}); await sweep(env);
  assert.equal(rows('challenges').length, 1, 'an open question was dropped');
  assert.deepEqual(rows('players').map(p => p.callsign), [callsign]);
  assert.deepEqual(rows('deletions').map(d => d.player).filter(p => !/^[\w-]{22}$/.test(p)), ['lately']);
  assert.equal(rows('deletions').length, 2);
  db.exec('UPDATE challenges SET expires = 1; UPDATE sessions SET expires = 1'); await sweep(env);
  assert.equal(rows('challenges').length + rows('sessions').length, 0);
  // playing counts: the day is renewed
  const { key } = await join(); db.exec(`UPDATE players SET seen = '${day(3)}'`);
  await enter(browser(), key); assert.ok(rows('players').some(p => p.seen === day(0)));
});

t('only our own page may ask, only known questions, not too many, not too long', async () => {
  const { b } = await join();
  for (const origin of ['https://evil.example', 'https://battle.play.example', 'null', '']) for (const what of ['in', 'new', 'out', 'delete', 'export']) assert.equal((await b.ask(what, {}, { origin })).status, 403, origin + what);
  for (const what of ['', 'constructor', '__proto__', 'me/', 'names/x', 'players']) { assert.equal((await b.ask(what)).status, 404, what); assert.equal((await b.ask(what, {})).status, 404, what); }
  const raw = (url, o) => api(new Request(SITE + url, o), env);
  assert.equal((await raw('/abcdme')).status, 404);
  assert.equal((await raw('/server/main.go')).status, 404);
  for (const body of ['', '{', '[]', '7', 'null', '"x"']) assert.equal((await raw('/api/in', { method: 'POST', body, headers: { origin: SITE } })).status, 400, body);
  assert.equal((await raw('/api/in', { method: 'POST', body: JSON.stringify({ x: 'x'.repeat(30000) }), headers: { origin: SITE } })).status, 413);
  const r = await b.ask('me');
  assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('access-control-allow-origin'), null);
  const keys = []; env.KNOCKS = { limit: async ({ key }) => { keys.push(key); return { success: false }; } };
  assert.equal((await b.ask('in', {}, { 'cf-connecting-ip': '2001:db8:1:2:aaaa::1' })).status, 429);
  assert.deepEqual(keys, ['2001:db8:1:2::']);
  assert.ok(!JSON.stringify(['players', 'passkeys', 'sessions', 'challenges', 'deletions'].map(rows)).includes('203.0.113'), 'an address was stored');
});
