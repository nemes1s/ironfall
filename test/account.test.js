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
    if (name === 'me') return yes({ callsign: s.who, created: '2027-01-01', passkeys: 1, email, recent: s.recent });
    if (name === 'in') return yes({});
    if (name === 'in/done') { s.recent = true; s.who = as; return yes({ callsign: as }); }
    if (name === 'code' && body.email !== own && !s.recent) return no('again');
    if (name === 'code') { s.done.push('code ' + body.email); return yes({ ticket: 't' }); }
    if (name === 'code/done') { s.recent = true; return yes({ callsign: s.who }); }
    if (!s.recent) return no('again');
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
