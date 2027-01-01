// Accounts: sign in with a passkey or a code by email, see what is kept, take it along or delete it. The server's side is
// server/world/api.mjs, the design docs/ONLINE.md. The way in is a battle with others (coop.js), or <site>/#account;
// the menu shows an account only to who is signed in.

const accountsHere = () => !!globalThis.COOP_AT; // only the hosted page has them
const RUN_BY = ''; // name and country of whoever runs the game: the law wants it here before accounts open to all
let accountBusy = false, accountStay = false;
let accountMe = null; // what the server said of who is signed in
let accountMail = null; // signing in by email: { ticket, password, fresh: no account has this address yet }. Lost on a reload, on purpose
let accountNext = null; // what waits for a fresh sign-in, as [work, back] for accountDo
let accountThen = null; // where to go once someone has signed in, whoever it is: a battle
let accountAddress = ''; // as typed, so a mistake can be mended
const passkeysHere = () => !!globalThis.PublicKeyCredential?.parseCreationOptionsFromJSON;

// The callsign of who is signed in here, so the menu can show it without asking the server on every visit.
// Only a label: the cookie, which no script can read, does the signing in.
const ACCOUNT_KEY = 'ironfall-account';
function rememberAccount(callsign) {
  try { if (callsign) localStorage.setItem(ACCOUNT_KEY, callsign); else localStorage.removeItem(ACCOUNT_KEY); } catch {}
}
function knownAccount() {
  try { return accountsHere() && localStorage.getItem(ACCOUNT_KEY); } catch { return null; }
}
function accountButton() {
  const callsign = knownAccount();
  return callsign ? `<button class="secondary" data-action="account">Account: ${escapeHtml(callsign)}</button>` : '';
}

// Next to the credits in the hangar.
function callsignCard() {
  const callsign = knownAccount();
  return callsign ? statCard('Callsign', escapeHtml(callsign)) : '';
}

// `as` is the account this page shows: the server does nothing that matters to another one.
async function askAccount(what, body) {
  const answer = await fetch('/api/' + what, body && { method: 'POST', body: JSON.stringify({ ...body, as: accountMe?.id }) }), said = await answer.json();
  if (!answer.ok) throw Object.assign(new Error(said.error), said);
  return said;
}

const ACCOUNT_ERRORS = {
  password: 'That is not the password.',
  taken: 'Someone else has that callsign now. Pick another.',
  enough: 'This account has as many passkeys as it can hold.',
  unknown: 'The account of that passkey no longer exists. You can remove the passkey in your password manager.',
  passkey: 'That passkey did not work here. Try again.',
  'too late': 'That took too long. Try again.',
  'signed out': 'You are signed out. Sign in again.',
  other: 'Another account is signed in here now. Nothing was done.',
  'slow down': 'Too many tries. Wait a minute.',
  address: 'That does not look like an email address.',
  code: 'That is not the code. Look again.',
  'code gone': 'That code no longer works. Ask for a new one.',
  mail: 'The code could not be sent. Check the address, or try again later.',
  'mail often': 'This address was sent three codes in an hour. Try again later.',
  'mail full': 'No more codes can be sent today. A passkey still works.',
  'mail taken': 'Another account uses that address.',
  last: 'The email is the only way into this account. Add a passkey first.',
  NotAllowedError: 'No passkey was used. Try again when you are ready.',
  InvalidStateError: 'This device already has a passkey for this account. Use another device.',
};
const accountError = e => ACCOUNT_ERRORS[e.message] ?? ACCOUNT_ERRORS[e.name] ?? 'That did not work. Try again in a minute.';

// One thing at a time; whatever goes wrong is said on the screen it came from.
// Work the server wants a fresh sign-in for goes on by itself after it, or with `after`. So it may not read the
// screen: by then that is another one.
async function accountDo(work, back = showAccount, after = work) {
  if (accountBusy) return;
  accountBusy = true;
  accountStay = dialog.querySelector('#account-stay')?.checked ?? accountStay;
  try { await work(); }
  catch (e) {
    if (e.message !== 'again') await back(accountError(e));
    else if (accountNext) await showMail('That is not the address of this account.'); // asked while proving who it is
    else { accountNext = [after, back]; accountAddress = ''; showAccountAgain(); }
  } finally { accountBusy = false; }
}
// Everyone who gets to the account, old or new and by whatever way, comes past showAccount: there it goes on.
function signInFirst(then) { accountThen = then; showAccount(); }
async function signedIn(callsign) {
  const next = accountNext;
  accountNext = null;
  if (!next) return showAccount();
  if (callsign !== accountMe?.callsign) return showAccount('That was another account. You are signed in to it now; nothing else was done.');
  accountBusy = false;
  return accountDo(...next);
}

const stayField = () => `<label class="stay"><input type="checkbox" id="account-stay" ${accountStay ? 'checked' : ''}> Keep me signed in (a cookie that stays 30 days)</label>
    <p>Signing in sets one cookie, used only to keep you signed in.</p>
    <button class="link" data-action="privacy">Privacy</button>`;
const accountBack = '<button class="link" data-action="modes">Back to menu</button>';

function waysIn({ passkeys, email }) {
  const keys = passkeys === 1 ? 'One passkey' : `${passkeys} passkeys`;
  if (!passkeys) return 'A code by email opens this account.';
  if (email) return `${keys} or a code by email ${passkeys === 1 ? 'opens' : 'open'} this account.`;
  return passkeys === 1 ? 'One passkey opens this account. Lose it, and the account is lost: add an email, or a second passkey from another device or a security key.' : `${keys} open this account.`;
}

async function showAccount(note = '') {
  const before = dialog.innerHTML;
  let me = null;
  try { me = await askAccount('me'); } catch {}
  if (me) rememberAccount(me.callsign);
  if (phase !== 'brief' || dialog.innerHTML !== before) return; // the player went on to something else meanwhile
  accountMe = me; accountMail = accountNext = null; accountAddress = '';
  if (me?.callsign && accountThen) { const go = accountThen; accountThen = null; go(); return; }
  if (!me) { showScreen(`<h1>Account</h1><p>The server does not answer right now. Try again in a minute.</p>${accountBack}`); return; }
  if (!me.callsign) {
    showScreen(`<h1>Account</h1><p>${note || (accountThen ? 'Battles with others take an account. Sign in, and you go straight there.' : 'Battles with others take an account. Playing alone needs none.')}</p>
    <div class="actions">${passkeysHere() ? '<button class="start-button" data-action="account-in" data-focus>Sign in with a passkey</button>' : ''}
    <button class="secondary" data-action="account-mail">Sign in with an email code</button>
    <button class="secondary" data-action="account-new">New account</button></div>
    ${stayField()}${accountBack}`);
    return;
  }
  showScreen(`<h1>${me.callsign}</h1><p>${note || `Since ${me.created}.`}</p>
    <p>${waysIn(me)}</p>
    <div class="actions">${passkeysHere() ? '<button class="start-button" data-action="account-add">Add a passkey</button>' : ''}
    <button class="secondary" data-action="account-mail">${me.email ? 'Change the email' : 'Add an email'}</button>
    ${me.email ? '<button class="secondary" data-action="account-mail-off">Remove the email</button>' : ''}
    <button class="secondary" data-action="account-export">Download my data</button>
    <button class="secondary" data-action="account-out">Sign out</button>
    <button class="secondary" data-action="account-delete">Delete account</button></div>
    <button class="link" data-action="privacy">Privacy</button>${accountBack}`);
}

async function showNewAccount(note = '') {
  const { names, closed } = await askAccount('names');
  const mail = accountMail?.fresh;
  showScreen(`<h1>New account</h1><p>${note || (mail ? 'No account has this email yet. Pick a callsign to make one. Other players will see it.' : 'Pick a callsign. Other players will see it. Your device then makes a passkey, which opens the account from now on.')}</p>
    ${closed && !accountMail?.password ? '<div class="invite"><input type="password" id="account-password" autocomplete="off" placeholder="Creator password" aria-label="Creator password"></div><p>Until the shared world opens, this takes the creator password.</p>' : ''}
    <div class="actions">${names.map(n => `<button class="secondary" data-action="account-make" data-name="${n}">${n}</button>`).join('')}</div>
    <button class="link" data-action="account-new">Other callsigns</button>
    ${mail ? '' : '<button class="link" data-action="account-mail">Use an email instead of a passkey</button>'}
    ${stayField()}<button class="link" data-action="account">Back</button>`);
  accountFields();
}
function accountFields() {
  for (const field of dialog.querySelectorAll('.invite input')) field.addEventListener('keydown', e => {
    e.stopPropagation(); // typing is not playing
    if (e.key === 'Enter') dialog.querySelector('.start-button')?.click();
  });
}

async function showMail(note = '') {
  const closed = !accountMe?.callsign && (await askAccount('names')).closed;
  accountMail = null;
  showScreen(`<h1>Email</h1><p>${note || (accountNext ? 'To be sure it is you: type the address of this account and get a code.' : accountMe?.callsign ? 'From now on, a code sent to this address opens your account.' : 'Type your address and get a code. New here? The same way makes your account.')}</p>
    <div class="invite"><input type="email" id="account-email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="Email address" aria-label="Email address" value="${escapeHtml(accountAddress)}" data-focus></div>
    ${closed ? '<div class="invite"><input type="password" id="account-password" autocomplete="off" placeholder="Creator password, for a new account" aria-label="Creator password, for a new account"></div><p>Until the shared world opens, a new account takes the creator password. Without it, only an address that has an account gets a code.</p>' : ''}
    <div class="actions"><button class="start-button" data-action="account-mail-send">Send me a code</button></div>
    <p>We use your address to send the code and keep only a scrambled fingerprint of it, to know you next time.</p>
    <button class="link" data-action="privacy">Privacy</button><button class="link" data-action="account">Back</button>`);
  accountFields();
}

function showCode(note = '') {
  showScreen(`<h1>Your code</h1><p>${note || 'Look for a mail from login@iron-hunger.online. Nothing after a minute? Look in spam.'}</p>
    <div class="invite"><input type="text" id="account-code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" placeholder="6 digits" aria-label="6-digit code" data-focus></div>
    <p>The code works for ten minutes, and only on this page: leave it open.</p>
    <div class="actions"><button class="start-button" data-action="account-code">Go on</button></div>
    <button class="link" data-action="account-mail">Send another code</button><button class="link" data-action="account">Back</button>`);
  accountFields();
}
// A code that has run out is no use on the screen it came from.
const orNewCode = screen => note => (note === ACCOUNT_ERRORS['code gone'] ? showMail : screen)(note);

const showAccountAgain = (note = '') => showScreen(`<h1>Is it you?</h1><p>${note || 'To be sure, sign in once more. Then it goes on from here.'}</p>
    <div class="actions">${accountMe?.passkeys && passkeysHere() ? '<button class="start-button" data-action="account-in" data-focus>Use my passkey</button>' : ''}
    ${accountMe?.email ? '<button class="secondary" data-action="account-mail">Use an email code</button>' : ''}
    <button class="secondary" data-action="account">Back</button></div>`);

const showAccountDelete = () => showScreen(`<h1>Delete account</h1><p>Your callsign, passkeys, email and progress are gone at once. Nobody can bring them back.</p>
    <p>Your device keeps its half of the passkey. Remove that in your password manager.</p>
    <div class="actions"><button class="secondary" data-action="account" data-focus>Keep it</button>
    <button class="secondary" data-action="account-delete-now">Delete for good</button></div>`);

// Keep in step with what server/world stores: docs/ONLINE.md, Privacy.
const showPrivacy = () => { phase = 'brief'; showScreen(`<h1>Privacy</h1>
    <p>Playing alone needs no account, and then we store nothing about you: your progress stays in your own browser. Battles with others take one. This is about accounts.</p>
    <h2>Who we are</h2><p>${RUN_BY || 'The name of who runs the game comes here before accounts open to everyone.'} Contact: privacy@iron-hunger.online.</p>
    <h2>What we store</h2><p>A random number for your account, your callsign, your passkeys' public keys, the day you joined and the day you last came. While you are signed in, when you signed in. For a day after you open or join a battle with others: which one, when, and from which sign-in; and for 12 hours a scrambled mark of your callsign, so that an old key to your seat opens nothing. If you use email codes: a scrambled fingerprint (keyed hash) of your address, never the address itself; if you only ask for a code, that fingerprint is gone within two hours. We do not ask for your name, and we do not store your network address or device.</p>
    <h2>Why</h2><p>To sign you in and keep your place in the game and in a battle (GDPR Art. 6(1)(b)). To stop floods, your network address is counted for one minute and then forgotten (Art. 6(1)(f)). No advertising, no tracking, nothing sold.</p>
    <h2>Cookie</h2><p>One, set when you sign in, only to keep you signed in. It ends with your browser, or after 30 days if you tick the box. Until you sign out, your browser also remembers your callsign, to show it on the menu and in the hangar.</p>
    <h2>What others see</h2><p>Your callsign.</p>
    <h2>Who handles it for us</h2><p>Cloudflare hosts the game and sends the codes, so it sees the address a code goes to and keeps it in its mail log for about 30 days. An address that refuses our mail stays on Cloudflare's block list until you ask us to remove it. The database is in the EU; Cloudflare is a US company and works under the EU's standard contractual clauses.</p>
    <h2>How long</h2><p>Until you delete it, or 24 months after you last came. We cannot warn you before that, as we do not have your address. Copies in backups are gone 30 days later. For 31 days we keep the random number of an account that was deleted, or whose email was removed, so that a restored backup cannot bring it back.</p>
    <h2>Your rights</h2><p>Under Account you can download everything, remove your email or delete the account, at once. You can also write to us, and complain to your data protection authority.</p>
    <div class="actions"><button class="start-button" data-action="account" data-focus>Account</button></div>${accountBack}`, true); };

async function makePasskey(ask, more) {
  const made = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(await askAccount('new', ask)) });
  return askAccount('new/done', { response: made.toJSON(), ...more });
}

const ACCOUNT_ACTIONS = {
  account: () => accountDo(showAccount),
  privacy: showPrivacy,
  'account-new': () => accountDo(passkeysHere() || accountMail?.fresh ? showNewAccount : showMail),
  'account-mail': () => accountDo(showMail),
  'account-mail-send': () => {
    const email = dialog.querySelector('#account-email').value, password = dialog.querySelector('#account-password')?.value;
    return accountDo(async () => {
      accountAddress = email;
      const { ticket } = await askAccount('code', { email, password });
      accountMail = { ticket, password };
      showCode();
    }, showMail);
  },
  'account-code': () => {
    const { ticket } = accountMail, code = dialog.querySelector('#account-code').value.replace(/\D/g, '');
    return accountDo(async () => {
      const said = await askAccount('code/done', { ticket, code, stay: accountStay });
      if (!said.fresh) return signedIn(said.callsign);
      accountMail.fresh = true;
      await showNewAccount();
    }, orNewCode(showCode));
  },
  'account-mail-off': () => accountDo(async () => { await askAccount('email/remove', {}); await showAccount('Your email is removed.'); }),
  'account-in': () => accountDo(async () => {
    const used = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(await askAccount('in', {})) });
    await signedIn((await askAccount('in/done', { response: used.toJSON(), stay: accountStay })).callsign);
  }, note => (accountNext ? showAccountAgain : showAccount)(note)),
  'account-make': button => accountDo(async () => {
    const ask = { callsign: button.dataset.name, password: accountMail?.password || dialog.querySelector('#account-password')?.value };
    if (accountMail?.fresh) await askAccount('code/new', { ...ask, ticket: accountMail.ticket, stay: accountStay });
    else await makePasskey(ask, { stay: accountStay });
    await showAccount('Welcome. This is your account.');
  }, orNewCode(showNewAccount)),
  'account-add': () => accountDo(async () => { await makePasskey({}); await showAccount('The new passkey works from now on.'); },
    showAccount, () => showAccount('That is you. Now tap Add a passkey once more.')), // Safari wants a tap of its own for each passkey
  'account-export': () => accountDo(async () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(await askAccount('export', {}), null, 2)], { type: 'application/json' }));
    link.download = 'iron-hunger-account.json';
    link.click();
    await showAccount('Downloaded: everything we keep about you.');
  }),
  'account-out': () => accountDo(async () => { await askAccount('out', {}); await showAccount('You are signed out.'); }),
  'account-delete': showAccountDelete,
  'account-delete-now': () => accountDo(async () => { await askAccount('delete', {}); await showAccount('The account is deleted.'); },
    showAccount, showAccountDelete), // never by itself
};

const accountLink = () => accountsHere() && { '#account': ACCOUNT_ACTIONS.account, '#privacy': showPrivacy }[location.hash];
// Back on the menu, the address no longer names the screen: or opening the link again would do nothing.
function leaveAccountLink() { accountThen = null; if (accountLink()) history.replaceState(null, '', location.pathname + location.search); }
// True if the page was opened at one of these screens.
function openAccountLink() {
  const open = accountLink();
  if (!open) return false;
  if (!explored) startMission(MISSIONS[0], upgradedStats); // a field to show behind the screen
  phase = 'brief';
  open();
  return true;
}
addEventListener('hashchange', () => { if (!coop && phase === 'brief') openAccountLink(); });
