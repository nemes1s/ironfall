// Battles with others need an account: the page's own server (server/world/api.mjs) opens rooms and gives seats, the
// battle server's Worker and door (server/cloudflare/) pass them on, and the real Go server has the last word.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { database, goServer, battleWorker, limiter, skipWorld, skipGo } = require('./hosted');

const SITE = 'https://play.example', BATTLES = 'https://battle.play.example', skip = skipGo || skipWorld;
let api, sweep, go, db, env, battles, build;
before(async () => {
  if (skip) return;
  ({ api, sweep } = await import('../server/world/api.mjs'));
  go = await goServer();
  build = (await (await fetch(`http://127.0.0.1:${go.port}/`)).text()).match(/COOP_BUILD = "(\w+)"/)[1];
});
after(() => go?.close());
beforeEach(async () => {
  if (skip) return;
  db = database();
  battles = await battleWorker(go.port, { SITE, STATUS_PASSWORD: 'only the owner knows' });
  env = { SITE, DB: db.DB, KNOCKS: limiter(1e9), MAILS: limiter(1e9), OPENS: limiter(1e9), EMAIL_KEY: 'k'.repeat(32), BATTLES: battles.BATTLES };
});
const t = (name, f) => test(name, { skip }, f);
const sleep = ms => new Promise(done => setTimeout(done, ms)), sha = x => require('crypto').createHash('sha256').update(x).digest('base64url');

// Someone with a browser; with a callsign, signed in.
let count = 0;
function player(callsign) {
  const token = String(++count).padStart(43, 'A'), p = { callsign, id: 'player-id-' + count, token };
  if (callsign) {
    db.sqlite.exec(`INSERT INTO players (id, callsign, created, seen) VALUES ('${p.id}', '${callsign}', '2027-01-01', '2027-01-01')`);
    db.sqlite.exec(`INSERT INTO sessions VALUES ('${sha(token)}', '${p.id}', ${Date.now()}, ${Date.now() + 1e7})`);
  }
  p.ask = async (what, body = {}) => {
    const r = await api(new Request(`${SITE}/api/${what}`, { method: 'POST', body: JSON.stringify(body), headers: { origin: SITE, 'cf-connecting-ip': '203.0.113.9', ...(callsign && { cookie: `__Host-session=${token}` }) } }), env);
    return { status: r.status, ...(await r.json()) };
  };
  return p;
}
// A page with the seat it was given, past the door.
async function play({ token, seatKey }) {
  const passed = await battles.door(new Request(`${BATTLES}/ws?room=${token}`, { headers: { origin: SITE, upgrade: 'websocket' } }));
  assert.ok(passed instanceof Request, 'refused at the door: ' + passed.status);
  const socket = new WebSocket(`ws://127.0.0.1:${go.port}/ws`), heard = [];
  socket.onmessage = e => heard.push(JSON.parse(e.data));
  await new Promise(done => { socket.onopen = done; });
  const send = m => socket.send(JSON.stringify(m));
  send({ t: 'hello', token, seatKey, build });
  const page = { heard, send, close: () => socket.close(), async until(what, ok) { for (let i = 0; ; i++) { const m = heard.find(ok); if (m) return m; assert.ok(i < 500, `${what}: ${JSON.stringify(heard.slice(-3))}`); await sleep(10); } } };
  await page.until('an answer', m => m.t === 'room' || m.t === 'error');
  return page;
}
async function duel(a = player('Grey Heron 42'), b = player('Silver Owl 90')) {
  const mine = await a.ask('room', { duel: true }), theirs = await b.ask('room/join', { room: mine.room });
  assert.deepEqual([mine.status, theirs.status], [200, 200], JSON.stringify([mine, theirs]));
  const pa = await play(mine), pb = await play(theirs);
  pb.send({ t: 'ready' });
  await pa.until('ready', m => m.t === 'room' && m.players[1]?.ready);
  return { a, b, mine, theirs, pa, pb, async fight() { pa.send({ t: 'start', difficulty: 'easy' }); for (const p of [pa, pb]) await p.until('the duel', m => m.t === 'begin'); } };
}

t('signed out: no room opens, no seat is given, and the server is not woken', async () => {
  const host = player('Grey Heron 42'), nobody = player();
  for (const what of ['room', 'room/join', 'battle']) assert.deepEqual(await nobody.ask(what, { room: 'A'.repeat(22) }), { status: 401, error: 'signed out' }, what);
  for (const room of ['', 'A'.repeat(22), 'rooms']) assert.equal((await battles.fetch(new Request(`${BATTLES}/ws?room=${room}`, { headers: { origin: SITE, upgrade: 'websocket' } }))).status, 404);
  for (const what of ['rooms', 'seat', 'awake']) await battles.fetch(new Request(`${BATTLES}/${what}`, { method: 'POST', body: what === 'seat' ? '{"t":"open","token":"x","name":"y"}' : '', headers: { origin: SITE } }));
  assert.equal(battles.starts, 0);
  assert.deepEqual(battles.asks, []);
  // With the invite alone nobody gets further, not even to the door: it names the room only to our own server.
  const open = await host.ask('room');
  assert.equal(battles.starts, 1);
  assert.equal((await nobody.ask('room/join', { room: open.room })).status, 401);
  assert.equal((await battles.fetch(new Request(`${BATTLES}/ws?room=${open.room}`, { headers: { origin: SITE, upgrade: 'websocket' } }))).status, 404);
  const sneak = await play({ token: open.token });
  assert.equal(sneak.heard.at(-1).code, 'freed', 'a seat without an account');
  assert.equal(db.rows('seats').length, 1);
});

t('a friend with the link gets a seat, and everybody shows the callsign', async () => {
  const { a, b, mine, pa } = await duel();
  assert.match(mine.room, /^[\w-]{22}$/);
  assert.equal(mine.duel, true);
  assert.deepEqual(pa.heard.findLast(m => m.t === 'room').players.map(p => p.name), [a.callsign, b.callsign]);
  assert.equal(battles.starts, 1);
  const c = player('Scarlet Harrier 77');
  assert.deepEqual(await c.ask('room/join', { room: mine.room }), { status: 409, error: 'full' });
  const asked = battles.asks.length;
  for (const room of ['A'.repeat(22), mine.token, '', null, 7, {}, [mine.room]]) assert.deepEqual(await c.ask('room/join', { room }), { status: 409, error: 'gone' }, JSON.stringify(room));
  assert.equal(battles.asks.length, asked, 'a made-up link reaches the battle server');
  assert.equal((await c.ask('room')).duel, false, 'co-op'); // and a refusal leaves nobody stuck
});

t('the battle server hears a callsign, and nothing else about anyone', async () => {
  const { a, b, mine } = await duel();
  await a.ask('battle'); await b.ask('room');
  const told = JSON.stringify(battles.asks);
  for (const p of [a, b]) for (const secret of [p.id, p.token, sha(p.token), SITE, '203.0.113']) assert.ok(!told.includes(secret), secret);
  assert.ok(!told.includes(mine.room), 'the invite');
  assert.deepEqual([...new Set(battles.asks.flatMap(Object.keys))].sort(), ['duel', 'name', 't', 'token']);
});

t('one battle at a time, also for two requests at once', async () => {
  const a = player('Grey Heron 42'), both = await Promise.all([a.ask('room'), a.ask('room'), a.ask('room')]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409, 409]);
  assert.equal(both.find(r => r.status === 409).error, 'elsewhere');
  const mine = both.find(r => r.status === 200), other = await player('Silver Owl 90').ask('room');
  assert.deepEqual(await a.ask('room'), { status: 409, error: 'elsewhere' });
  assert.deepEqual(await a.ask('room/join', { room: other.room }), { status: 409, error: 'elsewhere' });
  assert.equal((await a.ask('room/join', { room: mine.room })).status, 200, 'its own link');
  assert.throws(() => db.sqlite.exec(`INSERT INTO seats (player, room, battle, opened) VALUES ('${a.id}', 'x', 'y', 1)`), /UNIQUE/);
  // Never begun: leaving the lobby is enough to open another, also for two requests at once.
  const page = await play(await a.ask('battle'));
  page.send({ t: 'leave' }); await sleep(50);
  assert.deepEqual((await Promise.all([a.ask('room'), a.ask('room')])).map(r => r.status).sort(), [200, 409]);
  assert.equal(db.rows('seats').length, 2);
});

t('the next battle waits until five minutes after the last one began', async () => {
  const { a, b, pa, pb, fight } = await duel();
  await fight();
  assert.equal((await b.ask('room')).error, 'elsewhere', 'in the middle of one');
  pa.send({ t: 'leave' });
  await pb.until('won', m => m.t === 'over');
  const open = await player('Scarlet Harrier 77').ask('room', { duel: true });
  for (const no of [await a.ask('room'), await a.ask('room/join', { room: open.room })]) {
    assert.deepEqual([no.status, no.error], [409, 'rest']);
    assert.ok(no.rest > 280 && no.rest <= 300, no.rest);
  }
  // The server went to sleep or died since: it has forgotten, and is not woken to be asked.
  battles.container.running = false;
  const { starts } = battles;
  assert.deepEqual(await b.ask('battle'), { status: 200 });
  assert.equal(battles.starts, starts);
  assert.equal((await a.ask('room')).status, 200);
});

t('another window takes the battle over, and the first one is out', async () => {
  const { b, theirs, pa, pb, fight } = await duel();
  assert.deepEqual(await player('Scarlet Harrier 77').ask('battle'), { status: 200 }, 'who has none');
  await fight();
  const phone = await b.ask('battle');
  assert.deepEqual([phone.room, phone.token, phone.duel], [theirs.room, theirs.token, true]);
  await pb.until('told', m => m.t === 'error' && m.code === 'moved');
  const there = await play(phone);
  await there.until('the same duel', m => m.t === 'begin' && m.seed === pa.heard.find(x => x.t === 'begin').seed);
  assert.equal((await play(theirs)).heard.at(-1).code, 'moved', 'the old key still works');
  there.send({ t: 'leave' }); await sleep(50);
  assert.deepEqual(await b.ask('battle'), { status: 200 }, 'left, and brought back');
});

t('limits: five lobbies a minute and sixty requests, for each player', async () => {
  env.OPENS = limiter(1); env.KNOCKS = limiter(4);
  const a = player('Grey Heron 42'), b = player('Silver Owl 90');
  assert.equal((await a.ask('room')).status, 200);
  const { starts } = battles, asked = battles.asks.length;
  assert.deepEqual(await a.ask('room'), { status: 429, error: 'slow down' });
  assert.equal(battles.asks.length, asked);
  assert.equal((await b.ask('room')).status, 200, 'another player is shut out');
  assert.deepEqual(Object.keys(env.OPENS.seen), [a.id, b.id]);
  env.KNOCKS = { limit: async ({ key }) => ({ success: key !== a.id }) }; // from another network
  assert.deepEqual(await a.ask('battle'), { status: 429, error: 'slow down' });
  assert.equal((await b.ask('battle')).status, 200);
  assert.equal(battles.starts, starts);
});

t('the battle server does not answer: nothing is lost, and the next try works', async () => {
  const a = player('Grey Heron 42'), real = env.BATTLES, error = console.error;
  console.error = () => {};
  try {
    env.BATTLES = { seat: async () => { throw new Error('the server did not start'); } };
    assert.deepEqual(await a.ask('room'), { status: 503, error: 'busy' });
  } finally { console.error = error; }
  env.BATTLES = real;
  assert.equal((await a.ask('room')).status, 200);
});

t('what is kept of it is in the download, and goes with the account or after a day', async () => {
  const a = player('Grey Heron 42'), b = player('Silver Owl 90'), { room, token } = await a.ask('room');
  await b.ask('room/join', { room });
  const { seats } = await a.ask('export');
  assert.deepEqual(seats, db.rows('seats').filter(s => s.player === a.id));
  assert.deepEqual([seats[0].room, seats[0].battle], [room, token]);
  assert.equal((await a.ask('delete')).status, 200);
  assert.deepEqual(db.rows('seats').map(s => s.player), [b.id]);
  await sweep(env);
  assert.equal(db.rows('seats').length, 1, 'dropped while it may still be on');
  db.sqlite.exec(`UPDATE seats SET opened = ${Date.now() - 864e5 - 1}`);
  await sweep(env);
  assert.equal(db.rows('seats').length, 0);
});

t('the door forgets a room after a week, and no sooner', async () => {
  const a = player('Grey Heron 42'), b = player('Silver Owl 90'), known = token => battles.door(new Request(`${BATTLES}/ws?room=${token}`, { headers: { origin: SITE, upgrade: 'websocket' } })).then(r => r instanceof Request);
  const { token } = await a.ask('room');
  const age = days => battles.kept.set('rooms', Object.fromEntries(Object.entries(battles.kept.get('rooms')).map(([k]) => [k, Date.now() - days * 864e5])));
  age(6.9); assert.equal(await known(token), true);
  await b.ask('room'); assert.equal(Object.keys(battles.kept.get('rooms')).length, 2);
  age(7.1); assert.equal(await known(token), false);
  await player('Scarlet Harrier 77').ask('room');
  assert.equal(Object.keys(battles.kept.get('rooms')).length, 1, 'the list grows for ever');
});
