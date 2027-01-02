#!/usr/bin/env node
// Runs the browser pixel gates in headless Chrome, each on a freshly loaded page.
//   node test/browser/run.js                      every *-pixels.js gate
//   node test/browser/run.js style missile        some of them
//   node test/browser/run.js --size 390x800 style at another window size
// No dependencies: talks the DevTools protocol over Node's WebSocket. CHROME=<path> to override.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '../..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(done => setTimeout(done, ms));

// Pixel gates default to a retina Mac. On CPU-only runners use the game's 2D fallback at 1×:
// emulating WebGL in software stalls the battle for seconds at a time.
const cpuOnly = process.env.IRONFALL_CPU_ONLY === '1';
async function openBrowser({ width = 1280, height = 800, scale = cpuOnly ? 1 : 2, gpu = !cpuOnly } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--allow-file-access-from-files', `--window-size=${width},${height}`,
    ...(gpu ? ['--enable-unsafe-swiftshader'] : ['--disable-gpu', '--disable-3d-apis']), 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(portFile); i++) {
    if (i > 200) { chrome.kill(); throw new Error('Chrome did not start'); }
    await sleep(100);
  }
  await sleep(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });

  let nextId = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = message => {
    const data = JSON.parse(message.data);
    if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description ?? data.params.exceptionDetails.text);
    if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') errors.push(data.params.args.map(a => a.value ?? a.description).join(' '));
    if (!data.id) return;
    const [done, fail] = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) fail(new Error(data.error.message)); else done(data.result);
  };
  const send = (method, params = {}) => new Promise((done, fail) => {
    waiting.set(++nextId, [done, fail]);
    ws.send(JSON.stringify({ id: nextId, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });

  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return {
    errors, evaluate, send,
    // A fresh game on a clean slate: no saved campaign, options or tuning.
    async load(query = '') {
      await send('Page.navigate', { url: `file://${encodeURI(path.join(root, 'index.html'))}${query}` });
      for (let i = 0; ; i++) {
        await sleep(100);
        if (await evaluate(`document.readyState === 'complete' && typeof showBriefing === 'function'`).catch(() => false)) break;
        if (i > 100) throw new Error('page did not load: ' + errors.join('; '));
      }
      await evaluate(`localStorage.clear(); document.fonts.ready.then(() => 1)`);
      errors.length = 0;
    },
    mouse: (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }),
    async shot(file, clip) {
      const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { scale: 1, ...clip } }) });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
    async close() {
      ws.close();
      chrome.kill('SIGKILL');
      try { spawn('pkill', ['-9', '-f', profile], { stdio: 'ignore' }); } catch {}
      await sleep(200);
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--size');
  const [width, height] = (at >= 0 ? args.splice(at, 2)[1] : '1280x800').split('x').map(Number);
  const names = args.length ? args : fs.readdirSync(__dirname).filter(f => f.endsWith('-pixels.js')).map(f => f.replace('-pixels.js', ''));
  const browser = await openBrowser({ width, height });
  let failed = 0;
  try {
    for (const name of names) {
      await browser.load();
      let result;
      try { result = await browser.evaluate(fs.readFileSync(path.join(__dirname, `${name}-pixels.js`), 'utf8')); }
      catch (e) { result = `${name} threw: ${e.message}`; }
      if (browser.errors.length) result = `${name} page errors: ${browser.errors.join('; ')} | ${result}`;
      const text = String(result), verdict = text.match(/"verdict":"([^"]*)"/)?.[1] ?? text; // some gates add a picture
      if (!/^\w+_PIXELS_OK/.test(verdict)) failed++;
      console.log(verdict.slice(0, 1500));
    }
  } finally { await browser.close(); }
  process.exit(failed ? 1 : 0);
}

module.exports = { openBrowser, sleep };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
