// The way to the account screens and back (js/account.js). The server's side: test/accounts.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const later = () => new Promise(done => setImmediate(done));
// The hosted page, opened at `hash`; `me` is who the server says is signed in.
function hosted({ hash = '', me = null, storage = {}, at = 'https://battle.example', wait } = {}) {
  const p = { me, asked: [], storage, location: { hash, pathname: '/', search: '', origin: 'https://play.example' } };
  p.g = loadGame({ storage, globals: {
    COOP_AT: at, location: p.location, setTimeout, PublicKeyCredential: { parseCreationOptionsFromJSON() {} },
    history: { replaceState: (a, b, to) => { p.location.hash = to.includes('#') ? to.slice(to.indexOf('#')) : ''; } },
    fetch: async what => { p.asked.push(what); await wait; return { ok: true, json: async () => ({ callsign: p.me, created: '2027-01-01', passkeys: 1, recent: true }) }; },
  } });
  p.screen = () => p.g.run('dialog.innerHTML');
  p.menu = () => { p.g.run('showModeSelect()'); return p.screen(); };
  p.open = async () => { p.g.run('ACCOUNT_ACTIONS.account()'); await later(); await later(); return p.screen(); };
  return p;
}

test('the menu shows the callsign of who is signed in, and is the way to the account', async () => {
  const p = hosted({ hash: '#account', me: 'Silver Owl 90' });
  await later(); await later();
  assert.match(p.screen(), /<h1>Silver Owl 90<\/h1>/);
  assert.match(p.menu(), /<button[^>]*data-action="account"[^>]*>[^<]*Silver Owl 90/);
  assert.match(hosted({ storage: p.storage }).menu(), /Silver Owl 90/, 'forgotten after a reload');
  p.me = null; // signed out, deleted, or the cookie ran out
  await p.open();
  assert.doesNotMatch(p.menu(), /Silver Owl|data-action="account"/);
  assert.doesNotMatch(JSON.stringify(p.storage), /Silver Owl/);
});

test('the hangar shows the callsign next to the credits, to who is signed in', () => {
  const tabs = (storage, at) => {
    const { g } = hosted({ storage, at });
    return ['showHangar', 'showLab', 'showHeraldry'].map(tab => g.run(`if (mode !== 'run') startRun(7); campaign.contract = null; ${tab}(); dialog.innerHTML`));
  };
  const mine = tabs({ 'ironfall-account': 'Silver Owl 90' }), card = '<article class="stat-card fr"><small>Callsign</small><b>Silver Owl 90</b></article>';
  for (const [i, purse] of ['Credits', 'Credits', 'Marks'].entries()) assert.match(mine[i], new RegExp(`<small>${purse}</small><b>[^<]+</b></article>${card}`), 'tab ' + i);
  assert.doesNotMatch(tabs({ 'ironfall-account': '<img src=x onerror=alert(1)>' }).join(), /<img src=x/);
  for (const others of [tabs({}), tabs({ 'ironfall-account': 'Silver Owl 90' }, null)]) assert.doesNotMatch(others.join(), /callsign|Silver Owl/i);
  assert.match(tabs({})[0], /<small>Credits<\/small>/, 'mechs are bought and sold here');
});

test('nobody else sees a trace of accounts, and their menu asks our server nothing', () => {
  const p = hosted();
  assert.doesNotMatch(p.menu(), /account|callsign|sign in/i);
  assert.deepEqual(p.asked, []);
  assert.doesNotMatch(hosted({ storage: { 'ironfall-account': 'Silver Owl 90' }, at: null }).menu(), /Silver Owl/, 'a page without accounts');
  assert.doesNotMatch(hosted({ storage: { 'ironfall-account': '<img src=x onerror=alert(1)>' } }).menu(), /<img src=x/);
});

test('the link to the account works every time, also from the menu', async () => {
  for (const hash of ['#account', '#privacy']) {
    const p = hosted({ hash });
    await later(); await later();
    assert.match(p.screen(), /Account|Privacy/);
    p.menu();
    assert.equal(p.location.hash, '', 'the address still names the screen, so opening it again does nothing');
    p.location.hash = hash; p.g.dispatchWindow('hashchange', {});
    await later(); await later();
    assert.match(p.screen(), /<h1>(Account|Privacy)/);
  }
  const invite = hosted({ hash: '#something-else' });
  invite.menu();
  assert.equal(invite.location.hash, '#something-else', 'not ours to clear');
});

test('a slow answer never covers what the player went on to do', async () => {
  let answer; const p = hosted({ me: 'Silver Owl 90', wait: new Promise(done => { answer = done; }) });
  p.menu();
  p.g.run(`ACCOUNT_ACTIONS.account(); showBriefing(); phase = 'play'; overlay.hidden = true`);
  const before = p.screen();
  answer(); await later(); await later();
  assert.equal(p.screen(), before);
  assert.deepEqual(p.g.run('[phase, overlay.hidden].join()'), 'play,true');
});

// ---- "Is it you?": what cannot be undone wants a fresh sign-in, and then goes on where the player was ---
// A server whose sign-in is old until a passkey or code is used. `as` is whose passkey the device offers.
function stale({ as = 'Silver Owl 90', email = true } = {}) {
  const s = { recent: false, done: [], who: 'Silver Owl 90', fields: {} };
  const own = 'mine@mail.example', no = error => ({ ok: false, json: async () => ({ error }) }), yes = said => ({ ok: true, json: async () => said });
  const fetch = async (what, o) => {
    const name = what.slice(5), body = o && JSON.parse(o.body);
    if (name === 'me') return yes({ id: 'id of ' + s.who, callsign: s.who, created: '2027-01-01', passkeys: 1, email, recent: s.recent });
    if (name === 'in') return yes({});
    if (name === 'in/done') { s.recent = true; s.who = as; return yes({ callsign: as }); }
    if (name === 'code' && body.email !== own && !s.recent) return no('again');
    if (name === 'code') { s.done.push('code ' + body.email); return yes({ ticket: 't' }); }
    if (name === 'code/done') { s.recent = true; return yes({ callsign: s.who }); }
    if (!s.recent) return no('again');
    if (body.as !== 'id of ' + s.who) return no('other');
    s.done.push(`${name} of ${s.who}`);
    return yes({ player: {} });
  };
  s.g = loadGame({ globals: { COOP_AT: 'https://battle.example', location: { hash: '', pathname: '/', search: '' }, history: { replaceState() {} }, setTimeout, fetch, fields: s.fields,
    URL: { createObjectURL: () => '' }, Blob: class {}, navigator: { credentials: { get: async () => ({ toJSON: () => ({}) }), create: async () => ({ toJSON: () => ({}) }) } },
    PublicKeyCredential: { parseCreationOptionsFromJSON: o => o, parseRequestOptionsFromJSON: o => o } } });
  s.g.run(`showModeSelect(); dialog.querySelector = at => at.slice(1) in fields ? { value: fields[at.slice(1)] } : null; document.createElement = () => ({ click() {} })`);
  s.press = async action => { s.g.run(`ACCOUNT_ACTIONS['${action}']({ dataset: {} })`); for (let i = 0; i < 12; i++) await later(); return s.screen(); };
  s.type = (id, value) => { for (const k of Object.keys(s.fields)) delete s.fields[k]; if (id) s.fields[id] = value; };
  s.screen = () => s.g.run('dialog.innerHTML');
  return s;
}

test('after "Is it you?" the page goes on with what was asked', async () => {
  for (const [action, done] of [['account-export', 'export of Silver Owl 90'], ['account-mail-off', 'email/remove of Silver Owl 90']]) {
    const s = stale(); await s.press('account');
    assert.match(await s.press(action), /Is it you\?/);
    await s.press('account-in');
    assert.deepEqual(s.done, [done], action);
  }
  const s = stale(); await s.press('account'); await s.press('account-mail');
  s.type('account-email', 'new@mail.example');
  assert.match(await s.press('account-mail-send'), /Is it you\?/);
  s.type(); // that screen has no such field
  assert.match(await s.press('account-in'), /<h1>Your code<\/h1>/, 'the address has to be typed again');
  assert.deepEqual(s.done, ['code new@mail.example']);
});

test('a fresh sign-in alone neither deletes the account nor opens a passkey window unasked', async () => {
  const s = stale(); await s.press('account');
  assert.match(await s.press('account-delete-now'), /Is it you\?/);
  assert.match(await s.press('account-in'), /data-action="account-delete-now"/, 'not back at the question');
  assert.deepEqual(s.done, []);
  await s.press('account-delete-now');
  assert.deepEqual(s.done, ['delete of Silver Owl 90']);
  const k = stale(); await k.press('account'); await k.press('account-add'); // Safari wants a tap of its own for each passkey
  assert.match(await k.press('account-in'), /tap Add a passkey once more/);
  assert.deepEqual(k.done, []);
});

test('a page left open on "Delete account" does not delete whoever signed in since', async () => {
  const s = stale(); s.recent = true; await s.press('account');
  await s.press('account-delete');
  s.who = 'Grey Heron 42'; // in another window
  const screen = await s.press('account-delete-now');
  assert.deepEqual(s.done, []);
  assert.match(screen, /<h1>Grey Heron 42<\/h1>.*Another account is signed in here now. Nothing was done/s);
  await s.press('account-delete'); await s.press('account-delete-now');
  assert.deepEqual(s.done, ['delete of Grey Heron 42']);
});

test('what one account asked for is never done to another, nor later', async () => {
  const other = stale({ as: 'Grey Heron 42' }); await other.press('account'); await other.press('account-mail-off');
  assert.match(await other.press('account-in'), /<h1>Grey Heron 42<\/h1>[^]*another account/);
  assert.deepEqual(other.done, []);
  const left = stale(); await left.press('account'); await left.press('account-mail-off'); await left.press('account'); // Back
  assert.match(await left.press('account-in'), /<h1>Silver Owl 90<\/h1>/);
  assert.deepEqual(left.done, [], 'given up, and done all the same');
});

test('a code by email answers "Is it you?" too, only from the address of the account', async () => {
  const s = stale(); await s.press('account'); await s.press('account-mail-off');
  assert.match(await s.press('account-mail'), /address of this account/);
  s.type('account-email', 'wrong@mail.example');
  assert.match(await s.press('account-mail-send'), /not the address of this account/);
  s.type('account-email', 'mine@mail.example');
  assert.match(await s.press('account-mail-send'), /<h1>Your code<\/h1>/);
  s.type('account-code', '123456');
  await s.press('account-code');
  assert.deepEqual(s.done, ['code mine@mail.example', 'email/remove of Silver Owl 90']);
});

// ---- Battles with others take an account (js/coop.js). The servers' side: battles.test.js ----------------
const ROOM = 'r'.repeat(22), BATTLE = 'b'.repeat(22);
// The hosted page and a server with accounts: `seats` is what it answers to room, room/join and battle.
function battling({ hash = '', signedIn = false, known = signedIn, seats = {}, session = {}, slow } = {}) {
  const s = { signedIn, seats, asked: [], sockets: [], beats: [], fields: {}, location: { hash, pathname: '/', search: '', origin: 'https://play.example' } };
  const no = (error, more) => ({ ok: false, json: async () => ({ error, ...more }) }), yes = said => ({ ok: true, json: async () => said });
  let keys = 0;
  const fetch = async (what, o) => {
    if (!what.startsWith('/api/')) { s.beats.push([what, o.method]); return {}; }
    const name = what.slice(5), body = o && JSON.parse(o.body);
    if (name === 'me') return yes(s.signedIn ? { callsign: 'Silver Owl 90', created: '2027-01-01', passkeys: 1 } : { callsign: null });
    if (name === 'names') return yes({ names: ['Silver Owl 90'], closed: false });
    if (name === 'in' || name === 'new') return yes({});
    if (name === 'code') return yes({ ticket: 't' });
    if (['in/done', 'new/done', 'code/done'].includes(name)) { s.signedIn = true; return yes({ callsign: 'Silver Owl 90' }); }
    s.asked.push([name, body]);
    await slow;
    if (!s.signedIn) return no('signed out');
    const said = s.seats[name] ?? { room: ROOM, duel: !!body.duel };
    return said.error ? no(said.error, said) : yes(said.room ? { token: BATTLE, seatKey: 'key' + ++keys, ...said } : said);
  };
  s.g = loadGame({ storage: known ? { 'ironfall-account': 'Silver Owl 90' } : {}, globals: {
    COOP_BUILD: 'x', COOP_AT: 'https://battle.example', location: s.location, setTimeout, fetch, fields: s.fields, clearInterval() {}, setInterval: f => { s.beat = f; },
    history: { replaceState: (a, b, to) => { s.location.hash = to.includes('#') ? to.slice(to.indexOf('#')) : ''; } },
    sessionStorage: { getItem: k => session[k] ?? null, setItem: (k, v) => { session[k] = v; }, removeItem: k => { delete session[k]; } },
    WebSocket: class { constructor(url) { this.url = url; this.readyState = 1; this.sent = []; s.sockets.push(this); } send(t) { this.sent.push(JSON.parse(t)); } close() { this.closed = true; } },
    navigator: { credentials: { get: async () => ({ toJSON: () => ({}) }), create: async () => ({ toJSON: () => ({}) }) } },
    PublicKeyCredential: { parseCreationOptionsFromJSON: o => o, parseRequestOptionsFromJSON: o => o } } });
  s.g.run(`dialog.querySelector = at => at.slice(1) in fields ? { value: fields[at.slice(1)] } : null`);
  s.wait = async () => { for (let i = 0; i < 20; i++) await later(); return s.screen(); };
  s.press = (action, data = {}) => { s.g.dispatch('dialog', 'click', { target: { closest: () => ({ disabled: false, dataset: { action, ...data } }) } }); return s.wait(); };
  s.hear = m => { s.sockets.at(-1).onmessage({ data: JSON.stringify(m) }); return s.wait(); };
  s.hello = () => { const socket = s.sockets.at(-1); socket.onopen(); return [socket.url, socket.sent[0]]; };
  s.screen = () => s.g.run('dialog.innerHTML');
  return s;
}
const lobbyOf = (duel, name = 'Silver Owl 90') => ({ t: 'room', you: 0, leader: 0, phase: 'lobby', duel, owners: [0, 0, 0, 0], players: [{ seat: 0, here: true, name }] });

test('signed in, a new battle opens with one tap: no password, no name to type', async () => {
  for (const [action, kind, duel] of [['coop-create', 'coop', false], ['duel-create', 'duel', true]]) {
    const s = battling({ signedIn: true, known: false });
    await s.press(action);
    assert.deepEqual(s.asked, [['room', { duel }]]);
    assert.equal(s.location.hash, `#${kind}=${ROOM}`);
    assert.deepEqual(s.hello(), [`wss://battle.example/ws?room=${BATTLE}`, { t: 'hello', token: BATTLE, build: 'x', seatKey: 'key1' }]);
    await s.hear({ t: 'seat', seatKey: 'key1' });
    const lobby = await s.hear(lobbyOf(duel));
    assert.match(lobby, /Silver Owl 90 \(you\)/);
    assert.ok(lobby.includes(`https://play.example/#${kind}=${ROOM}`), 'friends are sent to the game, with the invite');
    assert.ok(!lobby.includes(BATTLE), 'the battle server\'s name for the room is in the invite');
    assert.doesNotMatch(lobby, /password|Your name/i);
    // The container is stopped 10 min after the last request, and an open socket may not count as one.
    s.beat();
    assert.deepEqual(s.beats, [['https://battle.example/awake', 'POST']]);
    s.g.run('leaveCoop()'); s.beat();
    assert.equal(s.beats.length, 1, 'left: the server may sleep');
  }
});

test('signed out, a tap on a battle asks to sign in, and then goes on to it', async () => {
  const ways = {
    passkey: async s => { await s.press('account-in'); },
    'a new account': async s => { await s.press('account-new'); await s.press('account-make', { name: 'Silver Owl 90' }); },
    'a code, after a look around': async s => { await s.press('account-mail'); await s.press('account'); await s.press('privacy'); await s.press('account'); await s.press('account-mail'); s.fields['account-email'] = 'a@b.example'; await s.press('account-mail-send'); s.fields['account-code'] = '123456'; await s.press('account-code'); },
  };
  for (const [way, signIn] of Object.entries(ways)) for (const invited of [false, true]) {
    const s = battling({ hash: invited ? `#duel=${ROOM}` : '' });
    if (invited) {
      assert.match(await s.wait(), /challenged to a duel[^]*data-action="coop-join"/);
      assert.deepEqual(s.asked, [], 'something was asked before Join');
    }
    assert.match(await s.press(invited ? 'coop-join' : 'duel-create'), /<h1>Account<\/h1>[^]*take an account[^]*account-in/, way);
    assert.equal(s.sockets.length, 0);
    await signIn(s);
    assert.deepEqual(s.asked.at(-1), invited ? ['room/join', { room: ROOM }] : ['room', { duel: true }], way);
    assert.equal(s.asked.length, 2, way);
    assert.equal(s.sockets.length, 1, `${way}: not in the battle`);
    assert.equal(s.location.hash.slice(-22), ROOM);
  }
});

test('back to the menu gives the battle up: a later sign-in opens none', async () => {
  const s = battling();
  await s.press('duel-create'); await s.press('modes'); await s.press('account');
  assert.match(await s.press('account-in'), /<h1>Silver Owl 90<\/h1>/);
  assert.equal(s.sockets.length, 0);
});

test('opening the game brings the battle here; who never signed in asks our server nothing', async () => {
  const s = battling({ signedIn: true, seats: { battle: { room: ROOM, duel: true } } });
  await s.wait();
  assert.deepEqual(s.asked, [['battle', {}]]);
  assert.equal(s.location.hash, `#duel=${ROOM}`);
  assert.equal(s.hello()[1].seatKey, 'key1');
  const none = battling({ signedIn: true, seats: { battle: {} } });
  assert.match(await none.wait(), /coop-create/, 'not on the menu');
  const ranOut = battling({ known: true }); // remembered, but the cookie is gone
  assert.match(await ranOut.wait(), /coop-create/);
  const stranger = battling();
  await stranger.wait();
  assert.deepEqual(stranger.asked, []);
  for (const x of [none, ranOut, stranger]) assert.equal(x.sockets.length, 0);
  // A reload goes back with the key it has, and asks nobody.
  const reloaded = battling({ hash: `#coop=${ROOM}`, signedIn: true, session: { 'ironfall-coop': JSON.stringify({ token: ROOM, battle: BATTLE, seatKey: 'mine' }) } });
  await reloaded.wait();
  assert.deepEqual(reloaded.asked, []);
  assert.deepEqual(reloaded.hello()[1], { t: 'hello', token: BATTLE, build: 'x', seatKey: 'mine' });
});

test('a slow answer never pulls the player out of what they went on to do', async () => {
  for (const seats of [{ battle: { room: ROOM, duel: true }, room: { room: ROOM } }, { battle: {}, room: { error: 'rest', rest: 9 } }]) for (const first of [null, 'duel-create']) {
    let arrive;
    const s = battling({ signedIn: true, seats, slow: new Promise(done => { arrive = done; }) });
    if (first) await s.press(first);
    await s.press('modes');
    s.g.run('startMission(MISSIONS[0], upgradedStats); phase = "play"');
    const before = s.screen();
    arrive();
    assert.equal(await s.wait(), before);
    assert.deepEqual([s.g.run('phase'), s.g.run('coop'), s.location.hash, s.sockets.length], ['play', null, '', 0]);
  }
});

test('the window that lost the battle says so, stays out, and can take it back', async () => {
  const s = battling({ signedIn: true, known: false, seats: { battle: { room: ROOM, duel: false } } });
  await s.press('coop-create'); await s.hear({ t: 'seat', seatKey: 'key1' }); await s.hear(lobbyOf(false));
  const told = await s.hear({ t: 'error', code: 'moved' });
  assert.match(told, /another window or on another device[^]*data-action="coop-here"[^>]*>Play here/);
  assert.equal(s.location.hash, '', 'a reload would go back with the old key');
  s.sockets[0].onclose();
  for (const f of s.g.listeners.online) f();
  for (let i = 0; i < 900; i++) s.g.step(); // 15 s
  await new Promise(done => setTimeout(done, 600)); // longer than the first wait between tries
  assert.equal(s.sockets.length, 1, 'reconnected by itself');
  assert.equal(s.asked.length, 1);
  await s.press('coop-here');
  assert.deepEqual(s.asked.at(-1), ['battle', {}]);
  assert.equal(s.hello()[1].seatKey, 'key2');
  s.seats.battle = {}; // over by now
  await s.hear({ t: 'error', code: 'moved' });
  assert.match(await s.press('coop-here'), /That battle is over/);
});

test('a refusal says why, and leads to the battle that is still open', async () => {
  const s = battling({ signedIn: true, known: false, seats: { room: { error: 'elsewhere' }, battle: { room: ROOM, duel: false } } });
  assert.match(await s.press('duel-create'), /<h1>Battle<\/h1>[^]*another battle open[^]*data-action="coop-here"/); // not "Co-op": it was a duel
  await s.press('coop-here');
  await s.hear({ t: 'seat', seatKey: 'key1' }); await s.hear(lobbyOf(false));
  assert.ok(!s.sockets.at(-1).sent.some(m => m.t === 'duel'), 'the co-op room it led to was made a duel');
  const tired = battling({ signedIn: true, known: false, seats: { room: { error: 'rest', rest: 135 } } });
  assert.match(await tired.press('duel-create'), /2:15/);
  for (const [error, words] of [['gone', /no longer leads anywhere/], ['full', /places[^]*taken/], ['started', /already begun/], ['busy', /not taking new battles/], ['slow down', /Too many tries/]]) {
    const no = battling({ hash: `#coop=${ROOM}`, signedIn: true, seats: { 'room/join': { error } } });
    await no.wait();
    assert.match(await no.press('coop-join'), words);
    assert.equal(no.sockets.length, 0);
  }
});

test('a place given up in the lobby is asked for again, and the lobby says how long the next battle waits', async () => {
  const s = battling({ signedIn: true, known: false });
  await s.press('coop-create'); await s.hear({ t: 'seat', seatKey: 'key1' }); await s.hear(lobbyOf(false));
  await s.hear({ t: 'error', code: 'freed' }); // the phone slept too long
  assert.deepEqual(s.asked.at(-1), ['room/join', { room: ROOM }]);
  assert.equal(s.hello()[1].seatKey, 'key2');
  await s.hear({ t: 'seat', seatKey: 'key2' }); await s.hear(lobbyOf(false));
  assert.match(await s.hear({ t: 'error', code: 'rest', rest: 61 }), /<h1>Lobby<\/h1>[^]*1:01/);
});
