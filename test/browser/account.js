#!/usr/bin/env node
// Browser gate for accounts: a real Chrome with a virtual passkey, a phone's size, against the page's Worker in
// Cloudflare's own local runtime with a local database: join, sign out, come back, add a passkey, download, delete.
//   node test/browser/account.js [folder for screenshots]   → ACCOUNT_OK. Needs Go and npm ci --prefix server/world.
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawn, spawnSync } = require('child_process');
const { openBrowser, sleep } = require('./run');

const WRANGLER = ['--yes', 'wrangler@4.177.0'], PASSWORD = 'a password for this test';
(async () => {
  const root = path.join(__dirname, '../..'), shots = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-account-'));
  const port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); }), site = `http://localhost:${port}`;
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', CI: '1' }, where = ['-c', 'wrangler.world.jsonc', '--persist-to', dir];
  const d1 = (...args) => { const r = spawnSync('npx', [...WRANGLER, 'd1', ...args, '--local', ...where], { cwd: root, env, encoding: 'utf8' }); if (r.status) throw new Error(r.stdout + r.stderr); return r.stdout; };
  const tables = () => JSON.stringify(['players', 'passkeys', 'sessions', 'challenges', 'codes', 'deletions', 'seats'].map(t => JSON.parse(d1('execute', 'iron-hunger', '--json', '--command', `SELECT * FROM ${t}`))[0].results));
  let log = '', failed = null, b;
  d1('migrations', 'apply', 'iron-hunger');
  const worker = spawn('npx', [...WRANGLER, 'dev', ...where, '--port', port, '--var', `SITE:${site}`, '--var', `CREATOR_PASSWORD:${PASSWORD}`, '--var', `EMAIL_KEY:${'k'.repeat(40)}`], { cwd: root, env, detached: true });
  for (const s of [worker.stdout, worker.stderr]) s.on('data', d => { log += d; });
  const until = async (what, code, seconds = 20) => {
    for (const end = Date.now() + seconds * 1000; !await b.evaluate(code).catch(() => false);) {
      if (Date.now() > end) throw new Error(`timed out: ${what} | ${await b.evaluate(`document.querySelector('#dialog')?.textContent.slice(0, 300)`).catch(() => '')} | ${b.errors.join('; ')} | ${log.slice(-800)}`);
      await sleep(50);
    }
  };
  const title = text => `document.querySelector('#dialog h1')?.textContent === ${JSON.stringify(text)}`, says = text => `document.querySelector('#dialog').textContent.includes(${JSON.stringify(text)})`;
  const press = action => b.evaluate(`document.querySelector('[data-action="${action}"]').click(); 1`);
  const fits = async name => { // nothing wider than the phone, everything big enough for a finger
    if (!await b.evaluate(`(() => { const d = document.querySelector('#dialog'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button, .stay, .invite input')].every(x => x.getBoundingClientRect().height >= 40); })()`)) throw new Error(`${name} does not fit on a phone`);
    if (shots) await b.shot(path.join(shots, name + '.png'));
  };
  const device = () => b.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  try {
    for (let i = 0; !await fetch(site + '/api/me').then(r => r.ok, () => false); i++) { if (i > 300) throw new Error('the Worker did not start: ' + log); await sleep(100); }
    b = await openBrowser({ width: 390, height: 664, scale: 1 });
    await b.send('WebAuthn.enable');
    await b.send('Page.enable');
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.blocked = []; addEventListener('securitypolicyviolation', e => blocked.push(e.blockedURI));` });
    const { authenticatorId: phone } = await device();
    await b.evaluate(`location.href = '${site}/#account'; 1`);
    await until('the account screen', `${title('Account')} && !!document.querySelector('[data-action="account-in"]')`);
    await fits('account');
    await press('account-new');
    await until('callsigns', `document.querySelectorAll('[data-action="account-make"]').length === 3`);
    await fits('account-new');
    await press('account-make');
    await until('the password is asked', says('That is not the password.'));
    const callsign = await b.evaluate(`document.querySelector('[data-action="account-make"]').dataset.name`);
    await b.evaluate(`document.querySelector('#account-password').value = '${PASSWORD}'; 1`);
    await press('account-make');
    await until('the account', `${title(callsign)} && ${says('One passkey opens this account')}`);
    await fits('account-mine');
    if (await b.evaluate('document.cookie') !== '') throw new Error('scripts can read the cookie');
    const [cookie, ...more] = (await b.send('Network.getCookies', { urls: [site] })).cookies;
    if (more.length || cookie.name !== '__Host-session' || !cookie.httpOnly || !cookie.secure || cookie.sameSite !== 'Strict' || !cookie.session) throw new Error('the cookie is not as promised: ' + JSON.stringify(cookie));
    await b.evaluate(`window.old = 1; location.reload(); 1`);
    await until('still signed in after a reload', `!window.old && ${title(callsign)}`);
    await press('modes');
    await until('the menu, with the callsign', `${title('Iron Hunger')} && ${says('Account: ' + callsign)} && location.hash === ''`);
    await fits('account-menu');
    await press('account');
    await until('the account from the menu', title(callsign));
    await press('modes');
    await until('the menu again', title('Iron Hunger'));
    await b.evaluate(`location.href = '${site}/#account'; 1`);
    await until('the link from the menu', title(callsign));
    await press('account-out');
    await until('signed out', says('You are signed out.'));
    await press('modes');
    await until('a menu without accounts', `${title('Iron Hunger')} && !/account/i.test(document.querySelector('#dialog').textContent)`);
    await b.evaluate(`location.href = '${site}/#account'; 1`);
    await until('the account screen again', `!!document.querySelector('[data-action="account-in"]')`);
    await b.evaluate(`document.querySelector('#account-stay').checked = true; 1`);
    await press('account-in');
    await until('back in', title(callsign));
    const days = ((await b.send('Network.getCookies', { urls: [site] })).cookies[0].expires - Date.now() / 1000) / 86400;
    if (Math.abs(days - 30) > 0.1) throw new Error(`"Keep me signed in" keeps for ${days} days`);
    // The same device has its passkey already; another one can be added.
    await press('account-add');
    await until('one passkey a device', says('This device already has a passkey'));
    const held = (await b.send('WebAuthn.getCredentials', { authenticatorId: phone })).credentials;
    await b.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: phone });
    const { authenticatorId: tablet } = await device();
    await press('account-add');
    await until('two passkeys', says('2 passkeys open this account'));
    // An old sign-in is not enough to take the data out. After a fresh one the download comes by itself.
    await b.evaluate(`window.file = null; { const make = URL.createObjectURL; URL.createObjectURL = x => { x.text().then(t => { file = JSON.parse(t); }); return make(x); }; } 1`);
    d1('execute', 'iron-hunger', '--command', 'UPDATE sessions SET signed_in = 1');
    await press('account-export');
    await until('asked again', title('Is it you?'));
    await fits('account-again');
    await press('account-in');
    await until('the download, without asking again', `!!window.file && ${says('Downloaded')}`);
    const file = JSON.parse(await b.evaluate('JSON.stringify(file)'));
    if (file.player.callsign !== callsign || file.passkeys.length !== 2 || file.sessions.length !== 1) throw new Error('the download is not whole: ' + JSON.stringify(file));
    await press('privacy');
    await until('privacy', title('Privacy'));
    await fits('account-privacy');
    await press('account');
    await until('the account again', title(callsign));
    await press('account-delete');
    await until('asked first', says('Nobody can bring them back'));
    await fits('account-delete');
    const before = tables();
    await press('account-delete-now');
    await until('deleted', says('The account is deleted.'));
    const after = tables(), traces = [callsign, ...file.passkeys.map(k => k.id), ...file.sessions.map(s => s.hash)];
    if (!traces.every(t => before.includes(t)) || traces.some(t => after.includes(t)) || after.split(file.player.id).length !== 2) throw new Error('not all is gone: ' + after);
    if ((await b.send('Network.getCookies', { urls: [site] })).cookies.length) throw new Error('the cookie stayed');
    await press('account-in');
    await until('a passkey without an account', says('The account of that passkey no longer exists'));
    await b.send('WebAuthn.clearCredentials', { authenticatorId: tablet }); // or it may offer the deleted account's passkey
    // From another network: this test is faster than the 60 requests a minute one address gets.
    await b.send('Network.enable');
    await b.send('Network.setExtraHTTPHeaders', { headers: { 'CF-Connecting-IP': '203.0.113.77' } });
    // The same by email. Nothing is sent: the local runtime writes each mail to a file and names it in its log.
    const address = 'pilot@mail.example', type = (id, text) => b.evaluate(`document.querySelector('#${id}').value = ${JSON.stringify(text)}; 1`);
    const askCode = async password => {
      const from = log.length;
      await until('the email screen', `!!document.querySelector('#account-email')`);
      await type('account-email', address);
      if (password) await type('account-password', password);
      await press('account-mail-send');
      await until('the code screen', title('Your code'));
      for (let i = 0; i < 100; i++, await sleep(50)) { const file = /Text: (\S+\.txt)/.exec(log.slice(from))?.[1]; if (file) return /\b\d{6}\b/.exec(fs.readFileSync(file, 'utf8'))[0]; }
      throw new Error('no mail: ' + log.slice(from));
    };
    await press('account-mail');
    await until('the email screen', `!!document.querySelector('#account-email')`);
    await type('account-email', 'nobody'); await press('account-mail-send');
    await until('a bad address', `${says('That does not look like an email address.')} && document.querySelector('#account-email').value === 'nobody'`);
    await fits('account-email');
    const code = await askCode(PASSWORD);
    await type('account-code', code === '000000' ? '000001' : '000000'); await press('account-code');
    await until('a wrong code', says('That is not the code.'));
    await fits('account-code');
    await type('account-code', `${code.slice(0, 3)} ${code.slice(3)}`); await press('account-code');
    await until('a callsign to pick', `${says('No account has this email yet')} && !document.querySelector('#account-password')`);
    await fits('account-email-new');
    const second = await b.evaluate(`document.querySelector('[data-action="account-make"]').dataset.name`);
    await press('account-make');
    await until('the account by email', `${title(second)} && ${says('A code by email opens this account.')}`);
    await press('account-mail-off');
    await until('the last way in stays', says('Add a passkey first.'));
    await press('account-add');
    await until('passkey and email', says('One passkey or a code by email opens this account.'));
    await fits('account-both');
    await press('account-out');
    await until('signed out again', says('You are signed out.'));
    await press('account-mail');
    { const again = await askCode(); await type('account-code', again); }
    await press('account-code');
    await until('back by email', title(second));
    if (tables().includes('pilot')) throw new Error('the address is in the database');
    // Add an email with an old sign-in: after the passkey the code is on its way, and nothing is typed twice.
    d1('execute', 'iron-hunger', '--command', 'UPDATE sessions SET signed_in = 1; DELETE FROM codes');
    await press('account-mail');
    await until('the email screen', `!!document.querySelector('#account-email')`);
    await type('account-email', 'second@mail.example'); await press('account-mail-send');
    await until('asked who it is', title('Is it you?'));
    { const from = log.length;
      await press('account-in');
      await until('the code screen by itself', title('Your code'));
      for (let i = 0; i < 100 && !/Text: \S+\.txt/.test(log.slice(from)); i++) await sleep(50);
      const mail = fs.readFileSync(/Text: (\S+\.txt)/.exec(log.slice(from))[1], 'utf8');
      await type('account-code', /\b\d{6}\b/.exec(mail)[0]); await press('account-code'); }
    await until('the email changed', `${title(second)} && ${says('a code by email')}`);
    await press('account-mail-off');
    await until('no email any more', `${says('Your email is removed.')} && ${says('One passkey opens this account')}`);
    await press('account-delete'); await press('account-delete-now');
    await until('the second account deleted', says('The account is deleted.'));
    if (/"email_hash"|"callsign":"\w/.test(tables())) throw new Error('something is left: ' + tables());
    if (held.length !== 1 || held[0].rpId !== 'localhost') throw new Error('the passkey is for another site');
    if (await b.evaluate('blocked.length')) throw new Error('blocked by our own rules: ' + await b.evaluate('blocked.join()'));
    const errors = b.errors.filter(e => !/status of 4\d\d/.test(e));
    if (errors.length) throw new Error(errors.join('; '));
  } catch (e) { failed = e; if (b && shots) await b.shot(path.join(shots, 'account-failed.png')).catch(() => {}); }
  await b?.close();
  try { process.kill(-worker.pid); } catch {}
  await sleep(300);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? 'ACCOUNT_FAIL ' + failed.message : 'ACCOUNT_OK');
  process.exit(failed ? 1 : 0);
})();
