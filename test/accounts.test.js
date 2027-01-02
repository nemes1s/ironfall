// The accounts API (server/world/api.mjs) on a real SQLite with our own tables, used as a browser would
// and attacked. The passkey is a software one that can misbehave. In a real browser: test/browser/account.js.
// Needs: npm ci --prefix server/world
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { database, skipWorld: skip } = require('./hosted');

const SITE = 'https://play.example', PASSWORD = 'correct horse battery';
let api, sweep, db, rows, env, post, logged; // post: the emails sent
const ADDRESS = 'pilot@mail.example';
before(async () => { if (!skip) ({ api, sweep } = await import('../server/world/api.mjs')); });

beforeEach(() => {
  if (skip) return;
  let DB;
  ({ sqlite: db, DB, rows } = database());
  post = []; logged = []; console.error = (...x) => logged.push(x.map(String).join(' '));
  env = { SITE, CREATOR_PASSWORD: PASSWORD, BATTLES: { seat: async () => ({}) }, DB, KNOCKS: { limit: async () => ({ success: true }) },
    EMAIL_KEY: 'k'.repeat(32), EMAIL: { send: async m => { post.push(m); } }, MAILS: { limit: async () => ({ success: true }) } };
});
const everything = () => JSON.stringify(['players', 'passkeys', 'sessions', 'challenges', 'codes', 'seats'].map(rows));

// A browser: keeps its cookie, and says where it is and, as the page does, whose account it shows: `as`.
function browser(origin = SITE) {
  const b = { cookie: '', set: '', async ask(what, body, headers = {}) {
    if (body && !('as' in body)) body = { ...body, as: rows('sessions').find(s => s.hash === b64(sha(b.cookie.split('=')[1] ?? '')))?.player };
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

t('a page that still shows one account never does a thing to another that signed in since', async () => {
  const a = await join(), b = await join(), { id } = await a.b.ask('me');
  assert.equal(id, rows('players').find(p => p.callsign === a.callsign).id);
  await enter(a.b, b.key); // in another window of the same browser
  const before = everything();
  const asks = [['delete', {}], ['export', {}], ['new', {}], ['code', { email: ADDRESS }], ['email/remove', {}]];
  for (const as of [id, undefined, null, 7]) for (const [what, body] of asks) assert.deepEqual(await a.b.ask(what, { ...body, as }).then(r => [r.status, r.error]), [409, 'other'], `${what} as ${as}`);
  assert.deepEqual([everything(), post.length], [before, 0]);
  // a code that was asked for by one is not added to the other
  await enter(a.b, a.key);
  const { ticket } = await a.b.ask('code', { email: ADDRESS });
  await enter(a.b, b.key);
  assert.equal((await a.b.ask('code/done', { ticket, code: codeIn(post.at(-1)), as: id })).error, 'other');
  assert.ok(rows('players').every(p => !p.email_hash));
  assert.equal((await a.b.ask('delete', {})).status, 200); // and B can still delete B
  assert.deepEqual(rows('players').map(p => p.callsign), [a.callsign]);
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
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY 1`).all().map(r => r.name);
  assert.deepEqual(tables, ['challenges', 'codes', 'deletions', 'mails', 'passkeys', 'players', 'seats', 'sessions']);
});

t('a deleted account is gone from every table at once; only its random number is noted', async () => {
  const { b, key, callsign } = await join(), other = await join(), id = rows('players').find(p => p.callsign === callsign).id;
  await b.ask('new', {}); // an open question names the player too
  db.exec(`INSERT INTO seats VALUES ('${id}', 'the invite', 'the battle', 1, 'a sign-in')`);
  assert.ok(everything().includes(id));
  assert.equal((await b.ask('delete', {})).status, 200);
  assert.match(b.set, /^__Host-session=; .*Max-Age=0/);
  for (const trace of [id, callsign, key.id]) assert.ok(!everything().includes(trace), trace);
  assert.equal(rows('seats').length, 0);
  assert.deepEqual(rows('deletions').map(d => [d.player, d.what]), [[id, 'account']]);
  assert.equal((await enter(browser(), key)).status, 400);
  assert.equal((await other.b.ask('me')).callsign, other.callsign);
});

t('signing in again keeps the battle this browser has; signing in as someone else takes its key along', async () => {
  const told = [], me = await join(), other = await join(), id = rows('players').find(p => p.callsign === me.callsign).id, mine = () => rows('sessions').find(s => s.player === id).hash;
  env.BATTLES = { seat: async ask => { told.push(ask); return {}; } };
  db.exec(`INSERT INTO seats VALUES ('${id}', 'the invite', 'the battle', 5, '${mine()}')`);
  await enter(me.b, me.key); // proving who it is
  assert.deepEqual([told.length, rows('seats')[0].session], [0, mine()]);
  await enter(me.b, other.key);
  assert.deepEqual(told.map(({ at, ...ask }) => [at > 5, ask]), [[true, { t: 'out', token: 'the battle', name: me.callsign }]]);
  assert.deepEqual([rows('seats')[0].session, rows('seats')[0].battle], [null, 'the battle']);
  // a battle server that does not answer keeps nobody signed in
  db.exec(`UPDATE seats SET player = '${rows('players').find(p => p.callsign === other.callsign).id}', session = '${rows('sessions').find(s => s.player !== id).hash}'`);
  env.BATTLES.seat = async () => { throw new Error('no answer'); };
  assert.equal((await me.b.ask('out', {})).status, 200);
  assert.equal((await me.b.ask('me')).callsign, null);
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
  for (const origin of ['https://evil.example', 'https://battle.play.example', 'null', '']) for (const what of ['in', 'new', 'out', 'delete', 'export', 'code', 'code/done', 'code/new', 'email/remove', 'room', 'room/join', 'battle']) assert.equal((await b.ask(what, {}, { origin })).status, 403, origin + what);
  for (const what of ['', 'constructor', '__proto__', 'me/', 'names/x', 'players', 'codes', 'code/']) { assert.equal((await b.ask(what)).status, 404, what); assert.equal((await b.ask(what, {})).status, 404, what); }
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

// ---- Email codes ---------------------------------------------------------------------------------------
const codeIn = mail => /\b(\d{6})\b/.exec(mail.text)[1], wrong = code => String((+code + 1) % 1e6).padStart(6, '0');
// Asks for a code and types it in. Gives what the server said to the code.
async function byMail(b, email = ADDRESS, more = {}) {
  const asked = await b.ask('code', { email, ...more });
  assert.equal(asked.status, 200, asked.error);
  return { ticket: asked.ticket, code: codeIn(post.at(-1)), ...(await b.ask('code/done', { ticket: asked.ticket, code: codeIn(post.at(-1)), stay: more.stay })) };
}
async function joinByMail(b = browser(), email = ADDRESS) {
  const { ticket, names } = await byMail(b, email, { password: PASSWORD });
  const made = await b.ask('code/new', { ticket, callsign: names[0], password: PASSWORD });
  assert.equal(made.status, 200, made.error);
  return { b, callsign: names[0] };
}

t('a new player joins with an email code and comes back with another', async () => {
  const b = browser(), first = await byMail(b, '  Pilot@Mail.Example ', { password: PASSWORD });
  assert.deepEqual([first.status, first.fresh, first.names.length, first.closed], [200, true, 3, true]);
  assert.equal(rows('players').length, 0, 'an account before a callsign');
  assert.equal((await b.ask('code/new', { ticket: first.ticket, callsign: first.names[1], password: PASSWORD })).status, 200);
  assert.deepEqual(await b.ask('me').then(m => [m.callsign, m.passkeys, m.email]), [first.names[1], 0, true]);
  const again = browser(), back = await byMail(again);
  assert.deepEqual([back.callsign, back.fresh], [first.names[1], undefined]);
  assert.match(again.set, /^__Host-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.match(await byMail(browser(), ADDRESS, { stay: true }).then(() => 'ok'), /ok/);
  assert.equal(rows('players').length, 1);
  assert.deepEqual(post.map(m => m.to), [ADDRESS, ADDRESS, ADDRESS]);
  assert.equal(post[0].from.email, 'login@iron-hunger.online');
  assert.doesNotMatch(post[0].text, /https?:/, 'a link in the mail');
});

t('the address is in no table, answer or log: only a hash nobody can make without our key', async () => {
  const { b } = await joinByMail();
  await b.ask('code', { email: 'other@mail.example', password: PASSWORD });
  env.EMAIL = { send: async m => { throw Object.assign(new Error(`could not deliver to ${m.to}`), { code: 'E_DELIVERY_FAILED' }); } };
  const failed = await browser().ask('code', { email: ADDRESS });
  assert.deepEqual([failed.status, failed.error], [502, 'mail']);
  const all = JSON.stringify(db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map(r => rows(r.name))) + JSON.stringify(logged) + JSON.stringify(await b.ask('export', {})) + JSON.stringify(await b.ask('me'));
  for (const trace of ['pilot', 'mail.example', 'other@', ...post.map(codeIn)]) assert.ok(!all.toLowerCase().includes(trace), trace);
  assert.match(logged.join(), /E_DELIVERY_FAILED/);
  const kept = rows('players')[0].email_hash;
  for (const plain of [sha(ADDRESS), crypto.createHmac('sha256', '').update(ADDRESS).digest()]) assert.notEqual(kept, b64(plain));
  env.EMAIL_KEY = 'x'.repeat(32); env.EMAIL = { send: async m => { post.push(m); } };
  assert.equal((await byMail(browser(), ADDRESS, { password: PASSWORD })).fresh, true, 'the hash does not depend on the key');
});

t('a code works once, for ten minutes, five tries, only where it was asked for', async () => {
  await joinByMail();
  db.exec('DELETE FROM codes');
  const ask = async () => { const { ticket } = await browser().ask('code', { email: ADDRESS }); return { ticket, code: codeIn(post.at(-1)) }; };
  const done = (ticket, code) => browser().ask('code/done', { ticket, code }).then(r => [r.status, r.error]);
  const one = await ask();
  for (const code of [wrong(one.code), '', null, 7, '12345', one.code + '0', {}, [one.code]]) assert.equal((await done(one.ticket, code))[0], 400, JSON.stringify(code));
  const two = await ask();
  assert.equal((await done(one.ticket, two.code))[0], 400, 'the code of another browser');
  for (let i = 0; i < 4; i++) assert.deepEqual(await done(two.ticket, wrong(two.code)), [400, 'code']);
  assert.equal((await done(two.ticket, two.code))[0], 200, 'the fifth try');
  assert.deepEqual(await done(two.ticket, two.code), [400, 'code gone'], 'twice');
  const three = await ask();
  for (let i = 0; i < 5; i++) await done(three.ticket, wrong(three.code));
  assert.deepEqual(await done(three.ticket, three.code), [400, 'code gone'], 'a sixth try');
  db.exec('DELETE FROM codes');
  const late = await ask();
  assert.ok(rows('codes')[0].expires <= Date.now() + 10 * 60e3);
  db.exec(`UPDATE codes SET expires = ${Date.now() - 1}`);
  assert.deepEqual(await done(late.ticket, late.code), [400, 'code gone'], 'too late');
  for (const ticket of [undefined, null, '', 7, {}, rows('codes')[0].browser]) assert.equal((await done(ticket, late.code))[0], 400);
  // the same code twice looks different in the database, or a reader could match it with a code of their own
  const real = crypto.webcrypto.getRandomValues;
  globalThis.crypto.getRandomValues = x => (x instanceof Uint32Array ? x.fill(482913) : real.call(crypto.webcrypto, x));
  try { db.exec('DELETE FROM codes'); assert.equal((await ask()).code, (await ask()).code); } finally { delete globalThis.crypto.getRandomValues; }
  assert.equal(new Set(rows('codes').map(c => c.code_hmac)).size, 2);
});

t('nobody can use us to flood a mailbox, and asking does not tell who has an account', async () => {
  await joinByMail();
  db.exec('DELETE FROM codes; DELETE FROM mails');
  const sent = post.length, answers = {};
  for (const email of [ADDRESS, 'stranger@mail.example']) for (let i = 0; i < 4; i++) { const r = await browser().ask('code', { email }); (answers[email] ??= []).push([r.status, r.error, typeof r.ticket, Object.keys(r).join()]); }
  assert.deepEqual(answers[ADDRESS], answers['stranger@mail.example']);
  assert.deepEqual(answers[ADDRESS].map(a => a[0]), [200, 200, 200, 429]);
  assert.equal(post.length - sent, 3, 'while accounts are closed, a stranger is sent mail');
  const guess = await browser().ask('code', { email: 'third@mail.example' });
  assert.deepEqual(await browser().ask('code/done', { ticket: guess.ticket, code: '123456' }).then(r => r.error), 'code');
  db.exec(`UPDATE codes SET expires = expires - 3600000`);
  assert.equal((await browser().ask('code', { email: ADDRESS })).status, 200, 'an hour later');
  // a day's total, for everybody together
  db.exec(`DELETE FROM codes; UPDATE mails SET n = 100`);
  const full = post.length, r = await browser().ask('code', { email: ADDRESS });
  assert.deepEqual([r.status, r.error, post.length], [503, 'mail full', full]);
  // and per network
  const keys = []; env.MAILS = { limit: async ({ key }) => { keys.push(key); return { success: false }; } };
  assert.equal((await browser().ask('code', { email: ADDRESS })).status, 429);
  assert.deepEqual(keys, ['203.0.113.9']);
});

t('only an address is an address', async () => {
  for (const email of ['', 'x', '@x.example', 'a@b', 'a b@x.example', 'a@x.example,b@x.example', 'a@x.example\nBcc: b@x.example', '<a@x.example>', `${'a'.repeat(250)}@x.example`, null, 7, {}, ['a@x.example']])
    assert.deepEqual(await browser().ask('code', { email, password: PASSWORD }).then(r => [r.status, r.error]), [400, 'address'], JSON.stringify(email));
  assert.equal(post.length, 0); assert.equal(rows('codes').length, 0);
});

t('until the world opens, joining by email needs the creator password too', async () => {
  assert.equal((await browser().ask('code', { email: ADDRESS, password: 'nope' })).status, 401);
  const b = browser(), { ticket, names: [callsign] } = await byMail(b, ADDRESS, { password: PASSWORD });
  for (const password of [undefined, '', 'nope']) assert.equal((await b.ask('code/new', { ticket, callsign, password })).status, 401);
  for (const callsign of ['Jan Jansen', '', null]) assert.equal((await b.ask('code/new', { ticket, callsign, password: PASSWORD })).status, 400);
  const taken = (await join()).callsign;
  assert.equal((await b.ask('code/new', { ticket, callsign: taken, password: PASSWORD })).status, 409);
  assert.equal((await b.ask('code/new', { ticket, callsign, password: PASSWORD })).status, 200, 'a mistake cost the code');
  assert.equal((await browser().ask('code/new', { ticket, callsign: 'Grey Heron 42', password: PASSWORD })).status, 400, 'two accounts from one code');
  // a code nobody has typed in yet makes no account
  const c = browser(), { ticket: unproved } = await c.ask('code', { email: 'new@mail.example', password: PASSWORD });
  assert.equal((await c.ask('code/new', { ticket: unproved, callsign: 'Grey Heron 42', password: PASSWORD })).status, 400);
  env.OPEN = 'yes';
  const open = browser(), { ticket: t2, names } = await byMail(open, 'free@mail.example');
  assert.equal((await open.ask('code/new', { ticket: t2, callsign: names[0] })).status, 200);
});

t('an email can be added to a passkey account, changed and removed, but never the last way in', async () => {
  const { b, key, callsign } = await join(), id = rows('players')[0].id;
  assert.equal((await b.ask('me')).email, false);
  assert.equal((await byMail(b)).callsign, callsign);
  assert.equal((await byMail(browser())).callsign, callsign);
  const old = rows('players')[0].email_hash;
  await byMail(b, 'second@mail.example');
  assert.notEqual(rows('players')[0].email_hash, old);
  assert.deepEqual(rows('deletions').map(d => [d.player, d.what]), [[id, 'email']], 'a restored backup brings the old one back');
  assert.ok(!everything().includes(old), 'the old hash is still somewhere');
  // another player's address cannot be taken, nor by someone who left the page open
  const other = await join();
  assert.deepEqual(await byMail(other.b, 'second@mail.example').then(r => [r.status, r.error]), [409, 'mail taken']);
  db.exec('UPDATE sessions SET signed_in = 1; DELETE FROM codes');
  assert.deepEqual(await b.ask('code', { email: 'thief@mail.example' }).then(r => [r.status, r.error]), [401, 'again']);
  assert.deepEqual(await b.ask('email/remove', {}).then(r => [r.status, r.error]), [401, 'again']);
  await enter(b, key);
  const { ticket } = await b.ask('code', { email: 'thief@mail.example' }); // asked in time, typed in too late
  db.exec('UPDATE sessions SET signed_in = 1');
  assert.deepEqual(await b.ask('code/done', { ticket, code: codeIn(post.at(-1)) }).then(r => [r.status, r.error]), [401, 'again']);
  await enter(b, key);
  assert.equal((await b.ask('email/remove', {})).status, 200);
  assert.equal(rows('players').find(p => p.id === id).email_hash, null);
  assert.equal(rows('deletions').length, 2);
  assert.equal((await b.ask('me')).email, false);
  const only = (await joinByMail(browser(), 'only@mail.example')).b;
  assert.deepEqual(await only.ask('email/remove', {}).then(r => [r.status, r.error]), [409, 'last']);
  assert.equal((await browser().ask('email/remove', {})).status, 401);
});

t('with an email alone, a fresh code proves it is you; then the account can go, hash and all', async () => {
  const { b, callsign } = await joinByMail(), hash = rows('players')[0].email_hash;
  db.exec('UPDATE sessions SET signed_in = 1; DELETE FROM codes');
  assert.equal((await b.ask('delete', {})).error, 'again');
  assert.equal((await byMail(b)).callsign, callsign);
  assert.equal(rows('sessions').length, 1);
  await browser().ask('code', { email: ADDRESS }); // an open code knows the address too
  const file = await b.ask('export', {});
  assert.equal(file.player.email_hash, hash);
  assert.ok(file.codes.length && file.codes.every(c => c.email_hash === hash));
  assert.ok(everything().includes(hash));
  assert.equal((await b.ask('delete', {})).status, 200);
  for (const trace of [hash, callsign]) assert.ok(!everything().includes(trace), trace);
  assert.ok(!JSON.stringify(rows('deletions')).includes(hash));
  assert.equal((await byMail(browser(), ADDRESS, { password: PASSWORD })).fresh, true);
});

t('codes are forgotten within two hours, and no key means no email sign-in', async () => {
  const { b } = await joinByMail();
  await sweep(env); assert.equal(rows('codes').length, 1, 'forgotten too soon: the hourly limit needs it');
  db.exec(`UPDATE codes SET expires = ${Date.now() - 51 * 60e3}; INSERT INTO mails VALUES ('2026-01-01', 9)`);
  await sweep(env);
  assert.equal(rows('codes').length, 0); assert.equal(rows('mails').filter(m => m.day === '2026-01-01').length, 0);
  for (const EMAIL_KEY of [undefined, '', 'short']) { env.EMAIL_KEY = EMAIL_KEY; assert.deepEqual(await browser().ask('code', { email: ADDRESS }).then(r => [r.status, r.error]), [503, 'mail']); }
  assert.equal((await b.ask('me')).email, true);
});
