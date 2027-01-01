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
