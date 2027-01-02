// Accounts, and the way into battles with others: everything under /api/. Runs in the page's Worker (worker.mjs);
// kept apart so Node can attack it (test/accounts.test.js, battles.test.js). What is stored and why: docs/ONLINE.md. Passkeys are checked by the library, not by us.
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { home } from '../cloudflare/gate.mjs';

const MINUTE = 60e3, DAY = 864e5, RECENT = 10 * MINUTE, ANSWER_IN = 5 * MINUTE;
const STAY = 30 * DAY, VISIT = DAY; // how long a session lasts, with and without "Keep me signed in"
const MAX_BODY = 20000, MAX_PASSKEYS = 10, MIN_PASSWORD = 16;
const HOUR = 60 * MINUTE, CODE_LASTS = 10 * MINUTE, CODE_TRIES = 5, CODES_AN_HOUR = 3, MAILS_A_DAY = 100, MIN_KEY = 32;
const SENDER = { email: 'login@iron-hunger.online', name: 'Iron Hunger' };
const KINDS = [-7, -257]; // ES256 and RS256: every passkey maker has one of them
const COOKIE = '__Host-session', COOKIE_RULES = 'Path=/; Secure; HttpOnly; SameSite=Strict';

// Nobody types a name, so none can be real or rude: a callsign is one of these, one of those and a number.
const FIRST = 'Amber Ashen Bitter Black Blue Brass Broken Cinder Cold Copper Crimson Dusty Ember Flint Frost Grey Hollow Iron Ivory Lone Pale Quiet Rusty Scarlet Silent Silver Slate Stone Storm Winter'.split(' ');
const SECOND = 'Anvil Badger Bison Condor Coyote Crow Falcon Fox Hammer Hare Harrier Hawk Heron Jackal Kestrel Lancer Lynx Mantis Marten Moth Osprey Otter Owl Raven Rook Sparrow Viper Warden Wolf Wren'.split(' ');
const pick = list => list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
const newCallsign = () => `${pick(FIRST)} ${pick(SECOND)} ${10 + crypto.getRandomValues(new Uint32Array(1))[0] % 90}`;
function isCallsign(text) {
  const [first, second, number, ...more] = typeof text === 'string' ? text.split(' ') : [];
  return FIRST.includes(first) && SECOND.includes(second) && /^[1-9]\d$/.test(number) && !more.length;
}

function threeCallsigns() {
  const names = new Set();
  while (names.size < 3) names.add(newCallsign()); // one that is taken is refused later; there are 81,000
  return [...names];
}

class No extends Error { constructor(status, why, more) { super(why); this.status = status; this.more = more; } } // the answer is no, and why
const say = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });
const text64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const bytes64 = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const random = n => text64(crypto.getRandomValues(new Uint8Array(n)));
const hash = async text => text64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
const day = (back = 0) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
const site = env => new URL(env.SITE).hostname;

// ---- Sessions: the cookie is the key, the database knows only its hash ---------------------------------
async function signedIn(request, env) {
  const token = /(?:^|;\s*)__Host-session=([\w-]{43})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1];
  if (!token) return null;
  const who = await env.DB.prepare('SELECT s.hash, s.player, s.signed_in, p.callsign, p.created, p.seen, p.email_hash FROM sessions s JOIN players p ON p.id = s.player WHERE s.hash = ? AND s.expires > ?').bind(await hash(token), Date.now()).first();
  if (who && who.seen !== day()) await env.DB.prepare('UPDATE players SET seen = ? WHERE id = ?').bind(day(), who.player).run();
  return who;
}
async function enter(ask, player, callsign) {
  const { env, who, body } = ask, token = random(32), fresh = await hash(token), stay = body.stay === true, lasts = stay ? STAY : VISIT;
  if (who && who.player !== player) await endSession(ask);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(who?.hash ?? ''), // the one this browser had
    env.DB.prepare('INSERT INTO sessions (hash, player, signed_in, expires) VALUES (?, ?, ?, ?)').bind(fresh, player, Date.now(), Date.now() + lasts),
    env.DB.prepare('UPDATE seats SET session = ? WHERE player = ? AND session = ?').bind(fresh, player, who?.hash ?? ''),
    env.DB.prepare('UPDATE players SET seen = ? WHERE id = ?').bind(day(), player),
  ]);
  return say({ callsign }, 200, { 'set-cookie': `${COOKIE}=${token}; ${COOKIE_RULES}${stay ? `; Max-Age=${STAY / 1000}` : ''}` });
}
const gone = () => say({}, 200, { 'set-cookie': `${COOKIE}=; ${COOKIE_RULES}; Max-Age=0` });
const isRecent = who => who.signed_in > Date.now() - RECENT;
// For what cannot be undone: an open page left alone is not enough, and the account it shows (`as`) must be the one
// that is signed in, as another window may have signed in someone else since.
function surely({ who, body }) {
  if (!who) throw new No(401, 'signed out');
  if (body.as !== who.player) throw new No(409, 'other');
  if (!isRecent(who)) throw new No(401, 'again');
}

// ---- Passkeys: we ask a question, the passkey signs it, and each question takes one answer -------------
const remember = (env, challenge, what, player = null, callsign = null) =>
  env.DB.prepare('INSERT INTO challenges (challenge, what, player, callsign, expires) VALUES (?, ?, ?, ?, ?)').bind(challenge, what, player, callsign, Date.now() + ANSWER_IN).run();
async function asked(env, what, response) {
  let challenge;
  try { ({ challenge } = JSON.parse(new TextDecoder().decode(bytes64(response.response.clientDataJSON)))); } catch {}
  const question = typeof challenge === 'string' && await env.DB.prepare('DELETE FROM challenges WHERE challenge = ? AND what = ? RETURNING *').bind(challenge, what).first();
  if (!question || question.expires < Date.now()) throw new No(400, 'too late');
  return question;
}
async function check(verify, env, challenge, more) {
  try {
    const result = await verify({ expectedChallenge: challenge, expectedOrigin: env.SITE, expectedRPID: site(env), requireUserVerification: true, ...more });
    if (result.verified) return result;
  } catch {} // what exactly was wrong helps only an attacker
  throw new No(400, 'passkey');
}

async function freeCallsign(env, callsign) {
  if (!isCallsign(callsign)) throw new No(400, 'callsign');
  if (await env.DB.prepare('SELECT 1 FROM players WHERE callsign = ?').bind(callsign).first()) throw new No(409, 'taken');
}

// ---- Email codes: the address is used to send one, and never kept or logged ----------------------------
// Keyed, or anyone with the database could hash a list of known addresses and compare.
async function keyed(env, text) {
  if ((env.EMAIL_KEY ?? '').length < MIN_KEY) throw new No(503, 'mail');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.EMAIL_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return text64(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}
const codeHash = (env, ticket, code) => keyed(env, `code:${ticket}:${code}`);
function address(text) {
  const email = typeof text === 'string' ? text.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[\w.!#$%&'*+/=?^`{|}~-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)) throw new No(400, 'address');
  return email;
}
async function sendCode(env, email, code) {
  const left = await env.DB.prepare('INSERT INTO mails (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n').bind(day(), MAILS_A_DAY).first();
  if (!left) throw new No(503, 'mail full');
  try {
    await env.EMAIL.send({ to: email, from: SENDER, subject: `${code} is your Iron Hunger code`,
      text: `Your code: ${code}\n\nType it in on the page that asked for it. It works once, for ten minutes.\n\nYou did not ask for it? Then do nothing: without the code nobody gets in. Never give it to anyone, us included.\n` });
  } catch (e) {
    console.error('code not sent:', e.code ?? e.name); // not the message: it can name the address
    throw new No(502, 'mail');
  }
}
// What goes with an email that is removed or replaced, so that a restored backup cannot bring it back either.
const forgetEmail = (env, who) => !who.email_hash ? [] : [
  env.DB.prepare('INSERT INTO deletions (player, what, at) VALUES (?, ?, ?)').bind(who.player, 'email', day()),
  env.DB.prepare('DELETE FROM codes WHERE email_hash = ?').bind(who.email_hash),
];

async function invited({ env, body }) {
  if (env.OPEN === 'yes') return;
  const password = env.CREATOR_PASSWORD ?? '';
  if (password.length < MIN_PASSWORD || typeof body.password !== 'string' || await hash(body.password) !== await hash(password)) throw new No(401, 'password');
}

// ---- Battles with others: one at a time for each player ------------------------------------------------
// `seats` has one row for each player: the last battle. Whether it is still on, and how long the next one has to
// wait, only the battle server knows, so we ask it when it matters. It hears a callsign and nothing else.
const needsAccount = who => { if (!who) throw new No(401, 'signed out'); };
const lastSeat = ({ env, who }) => env.DB.prepare('SELECT room, battle, opened, session FROM seats WHERE player = ?').bind(who.player).first();
async function battles({ env, who }, t, battle, more) {
  try { return await env.BATTLES.seat({ t, token: battle, name: who.callsign, ...more }); }
  catch (e) { console.error(e); throw new No(503, 'busy'); }
}
// Notes the claim to a seat, then makes it. Of two at once only the first still finds the row as we read it, and of
// two that overtake each other on the way the battle server honours the one with the higher number, in the table too:
// a player never has two seats. One that is refused needs no undoing: the next time the battle server says there is none.
async function claim({ env, who }, { room, battle }, last, session = who.hash) {
  const row = await env.DB.prepare('INSERT INTO seats (player, room, battle, opened, session) VALUES (?, ?, ?, ?, ?) ON CONFLICT (player) DO UPDATE SET room = excluded.room, battle = excluded.battle, opened = max(excluded.opened, seats.opened + 1), session = excluded.session WHERE seats.opened = ? RETURNING opened')
    .bind(who.player, room, battle, Date.now(), session, last?.opened ?? 0).first();
  if (!row) throw new No(409, 'elsewhere');
  return row.opened;
}
async function sit(ask, t, there, last, more) {
  const at = await claim(ask, there, last), { code, seatKey, duel = false } = await battles(ask, t, there.battle, { at, ...more });
  if (code) throw new No(409, code);
  return say({ room: there.room, token: there.battle, seatKey, duel });
}
// Another room only if the last battle is over and began long enough ago.
async function isFree(ask, last) {
  const { seated, rest } = last ? await battles(ask, 'ask', last.battle) : {};
  if (seated) throw new No(409, 'elsewhere');
  if (rest) throw new No(409, 'rest', { rest });
}
// This browser signs out: if it has the battle, its key goes too. The seat stays, for the player's next sign-in.
// A battle server that does not answer stops nobody from signing out.
async function endSession(ask) {
  const last = await lastSeat(ask);
  if (last?.session === ask.who.hash) try { await battles(ask, 'out', last.battle, { at: await claim(ask, last, last, null) }); } catch (e) { if (!(e instanceof No)) throw e; }
}

const ROUTES = {
  async 'POST room'(ask) {
    const { env, who, body } = ask, fresh = { room: random(16), battle: random(16) };
    needsAccount(who);
    if (!(await env.OPENS.limit({ key: who.player })).success) throw new No(429, 'slow down');
    const last = await lastSeat(ask);
    await isFree(ask, last);
    return sit(ask, 'open', fresh, last, { duel: body.duel === true });
  },

  async 'POST room/join'(ask) { // from a friend's link
    const { env, who, body: { room } } = ask;
    needsAccount(who);
    const there = typeof room === 'string' && await env.DB.prepare('SELECT room, battle FROM seats WHERE room = ?').bind(room).first();
    if (!there) throw new No(409, 'gone'); // nobody is in it
    const last = await lastSeat(ask);
    if (last?.room !== room) await isFree(ask, last);
    return sit(ask, 'seat', there, last);
  },

  async 'POST battle'(ask) { // the battle this player has, for this window from now on; the one before is out
    needsAccount(ask.who);
    const last = await lastSeat(ask);
    return last && (await battles(ask, 'ask', last.battle)).seated ? sit(ask, 'seat', last, last) : say({});
  },

  async 'GET me'({ env, who }) {
    if (!who) return say({ callsign: null });
    const { n } = await env.DB.prepare('SELECT count(*) AS n FROM passkeys WHERE player = ?').bind(who.player).first();
    return say({ id: who.player, callsign: who.callsign, created: who.created, passkeys: n, email: !!who.email_hash, recent: isRecent(who) });
  },

  async 'GET names'({ env }) {
    return say({ names: threeCallsigns(), closed: env.OPEN !== 'yes' });
  },

  // A new account, or one more passkey for the account that is signed in.
  async 'POST new'(ask) {
    const { env, who, body } = ask;
    let player, callsign, passkeys = [];
    if (who) {
      surely(ask);
      ({ player, callsign } = who);
      passkeys = (await env.DB.prepare('SELECT id FROM passkeys WHERE player = ?').bind(player).all()).results;
      if (passkeys.length >= MAX_PASSKEYS) throw new No(409, 'enough');
    } else {
      await invited({ env, body });
      ({ callsign } = body);
      await freeCallsign(env, callsign);
      player = random(16);
    }
    const options = await generateRegistrationOptions({
      rpName: 'Iron Hunger', rpID: site(env), userID: new TextEncoder().encode(player), userName: callsign, userDisplayName: callsign,
      attestationType: 'none', excludeCredentials: passkeys, supportedAlgorithmIDs: KINDS, timeout: ANSWER_IN,
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    await remember(env, options.challenge, 'new', player, who ? null : callsign);
    return say(options);
  },

  async 'POST new/done'(ask) {
    const { env, who, body } = ask, { challenge, player, callsign } = await asked(env, 'new', body.response);
    if (!callsign && who?.player !== player) throw new No(401, 'signed out');
    const { registrationInfo: { credential } } = await check(verifyRegistrationResponse, env, challenge, { response: body.response, supportedAlgorithmIDs: KINDS });
    try {
      await env.DB.batch([
        ...(callsign ? [env.DB.prepare('INSERT INTO players (id, callsign, created, seen) VALUES (?, ?, ?, ?)').bind(player, callsign, day(), day())] : []),
        env.DB.prepare('INSERT INTO passkeys (id, player, public_key, counter) VALUES (?, ?, ?, ?)').bind(credential.id, player, text64(credential.publicKey), credential.counter),
      ]);
    } catch (e) { if (/UNIQUE/.test(e.message)) throw new No(409, 'taken'); throw e; }
    return callsign ? enter(ask, player, callsign) : say({ callsign: who.callsign });
  },

  async 'POST in'({ env }) {
    const options = await generateAuthenticationOptions({ rpID: site(env), userVerification: 'required', timeout: ANSWER_IN }); // no list: the browser offers what it has
    await remember(env, options.challenge, 'in');
    return say(options);
  },

  async 'POST in/done'(ask) {
    const { env, body: { response } } = ask, { challenge } = await asked(env, 'in', response);
    const key = typeof response.id === 'string' && await env.DB.prepare('SELECT k.*, p.callsign FROM passkeys k JOIN players p ON p.id = k.player WHERE k.id = ?').bind(response.id).first();
    if (!key) throw new No(400, 'unknown');
    if (response.response.userHandle !== text64(new TextEncoder().encode(key.player))) throw new No(400, 'passkey');
    const { authenticationInfo } = await check(verifyAuthenticationResponse, env, challenge, { response, credential: { id: key.id, publicKey: bytes64(key.public_key), counter: key.counter } });
    await env.DB.prepare('UPDATE passkeys SET counter = ? WHERE id = ?').bind(authenticationInfo.newCounter, key.id).run();
    return enter(ask, key.player, key.callsign);
  },

  // A code by email: signs in, joins, or adds the address to the account that is signed in.
  async 'POST code'(ask) {
    const { env, who, body, from } = ask;
    if (!(await env.MAILS.limit({ key: from })).success) throw new No(429, 'slow down');
    const email = address(body.email), email_hash = await keyed(env, `email:${email}`);
    if (body.password) await invited({ env, body });
    if (who && who.email_hash !== email_hash) surely(ask);
    const ticket = random(32), code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0'), now = Date.now();
    const made = await env.DB.prepare('INSERT INTO codes (browser, email_hash, code_hmac, tries, proved, expires) SELECT ?, ?, ?, 0, 0, ? WHERE (SELECT count(*) FROM codes WHERE email_hash = ? AND expires > ?) < ? RETURNING browser')
      .bind(await hash(ticket), email_hash, await codeHash(env, ticket, code), now + CODE_LASTS, email_hash, now + CODE_LASTS - HOUR, CODES_AN_HOUR).first();
    if (!made) throw new No(429, 'mail often');
    // While accounts are closed a stranger's address gets no mail, only the same answer (a little sooner).
    const welcome = env.OPEN === 'yes' || body.password || who || await env.DB.prepare('SELECT 1 FROM players WHERE email_hash = ?').bind(email_hash).first();
    if (welcome) await sendCode(env, email, code);
    return say({ ticket });
  },

  async 'POST code/done'(ask) {
    const { env, who, body: { ticket, code } } = ask;
    if (typeof ticket !== 'string' || typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new No(400, 'code');
    const browser = await hash(ticket); // the try is counted before the code is looked at, so many at once gain nothing
    const asked = await env.DB.prepare('UPDATE codes SET tries = tries + 1 WHERE browser = ? AND expires > ? AND tries < ? AND proved = 0 RETURNING email_hash, code_hmac').bind(browser, Date.now(), CODE_TRIES).first();
    if (!asked) throw new No(400, 'code gone');
    if (asked.code_hmac !== await codeHash(env, ticket, code)) throw new No(400, 'code');
    const player = await env.DB.prepare('SELECT id, callsign FROM players WHERE email_hash = ?').bind(asked.email_hash).first();
    const adding = who && who.email_hash !== asked.email_hash, fresh = !who && !player;
    if (adding) surely(ask);
    if (adding && player) throw new No(409, 'mail taken');
    if (!await env.DB.prepare('UPDATE codes SET proved = ? WHERE browser = ? AND proved = 0 RETURNING browser').bind(fresh ? 1 : 2, browser).first()) throw new No(400, 'code gone');
    if (fresh) return say({ fresh, names: threeCallsigns(), closed: env.OPEN !== 'yes' });
    if (!adding) return enter(ask, player.id, player.callsign);
    await env.DB.batch([...forgetEmail(env, who), env.DB.prepare('UPDATE players SET email_hash = ? WHERE id = ?').bind(asked.email_hash, who.player)]);
    return say({ callsign: who.callsign });
  },

  async 'POST code/new'(ask) { // a right code, but no account yet: now with a callsign
    const { env, body: { ticket, callsign } } = ask, player = random(16);
    await invited(ask);
    await freeCallsign(env, callsign);
    const proved = typeof ticket === 'string' && await env.DB.prepare('UPDATE codes SET proved = 2 WHERE browser = ? AND proved = 1 AND expires > ? RETURNING email_hash').bind(await hash(ticket), Date.now()).first();
    if (!proved) throw new No(400, 'code gone');
    try { await env.DB.prepare('INSERT INTO players (id, callsign, created, seen, email_hash) VALUES (?, ?, ?, ?, ?)').bind(player, callsign, day(), day(), proved.email_hash).run(); }
    catch (e) { if (/UNIQUE/.test(e.message)) throw new No(409, 'taken'); throw e; }
    return enter(ask, player, callsign);
  },

  async 'POST email/remove'(ask) {
    const { env, who } = ask;
    surely(ask);
    if (!await env.DB.prepare('SELECT 1 FROM passkeys WHERE player = ?').bind(who.player).first()) throw new No(409, 'last'); // nobody could sign in any more
    await env.DB.batch([...forgetEmail(env, who), env.DB.prepare('UPDATE players SET email_hash = NULL WHERE id = ?').bind(who.player)]);
    return say({});
  },

  async 'POST out'(ask) {
    const { env, who } = ask;
    if (who) await endSession(ask);
    if (who) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(who.hash).run();
    return gone();
  },

  async 'POST export'(ask) {
    const { env, who } = ask;
    surely(ask);
    const of = async (table, column, value = who.player) => (await env.DB.prepare(`SELECT * FROM ${table} WHERE ${column} = ?`).bind(value).all()).results;
    return say({ player: (await of('players', 'id'))[0], passkeys: await of('passkeys', 'player'), sessions: await of('sessions', 'player'), codes: await of('codes', 'email_hash', who.email_hash ?? ''), seats: await of('seats', 'player') });
  },

  async 'POST delete'(ask) {
    const { env, who } = ask;
    surely(ask);
    const last = await lastSeat(ask);
    await env.DB.batch([ // passkeys, sessions and the seat go with the player
      env.DB.prepare('INSERT INTO deletions (player, what, at) VALUES (?, ?, ?)').bind(who.player, 'account', day()),
      env.DB.prepare('DELETE FROM challenges WHERE player = ?').bind(who.player),
      env.DB.prepare('DELETE FROM codes WHERE email_hash = ?').bind(who.email_hash ?? ''),
      env.DB.prepare('DELETE FROM players WHERE id = ?').bind(who.player),
    ]);
    if (last) try { await battles(ask, 'leave', last.battle, { at: Math.max(Date.now(), last.opened + 1) }); } catch (e) { if (!(e instanceof No)) throw e; } // deleted all the same
    return gone();
  },
};

export async function api(request, env) {
  const { pathname } = new URL(request.url), { method, headers } = request, route = pathname.startsWith('/api/') && ROUTES[`${method} ${pathname.slice(5)}`];
  if (!route) return say({ error: 'not found' }, 404);
  if (method === 'POST' && headers.get('origin') !== env.SITE) return say({ error: 'forbidden' }, 403);
  const from = home(headers.get('cf-connecting-ip') ?? 'unknown');
  if (!(await env.KNOCKS.limit({ key: from })).success) return say({ error: 'slow down' }, 429);
  let body = {};
  if (method === 'POST') {
    const text = +(headers.get('content-length') ?? 0) > MAX_BODY ? null : await request.text();
    if (text === null || text.length > MAX_BODY) return say({ error: 'too long' }, 413);
    try { body = JSON.parse(text); } catch { body = null; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return say({ error: 'not understood' }, 400);
  }
  const who = await signedIn(request, env);
  if (who && !(await env.KNOCKS.limit({ key: who.player })).success) return say({ error: 'slow down' }, 429); // from many networks
  try { return await route({ env, body, from, who }); }
  catch (e) { if (e instanceof No) return say({ error: e.message, ...e.more }, e.status); throw e; }
}

// Every hour: what has run out goes, and so do accounts nobody used for two years.
export const sweep = env => env.DB.batch([
  env.DB.prepare('DELETE FROM challenges WHERE expires < ?').bind(Date.now()),
  env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()),
  env.DB.prepare('DELETE FROM codes WHERE expires < ?').bind(Date.now() + CODE_LASTS - HOUR), // kept an hour for CODES_AN_HOUR
  env.DB.prepare('DELETE FROM mails WHERE day < ?').bind(day()),
  env.DB.prepare('DELETE FROM seats WHERE opened < ?').bind(Date.now() - DAY),
  env.DB.prepare(`INSERT INTO deletions (player, what, at) SELECT id, 'account', ? FROM players WHERE seen < ?`).bind(day(), day(731)),
  env.DB.prepare('DELETE FROM players WHERE seen < ?').bind(day(731)),
  env.DB.prepare('DELETE FROM deletions WHERE at < ?').bind(day(31)), // backups are kept 30 days
]);
