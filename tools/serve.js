#!/usr/bin/env node
// Serves the game to phones on this Wi-Fi or Tailscale, and reloads open pages when code changes.
//   npm run phone        start in the background and print the addresses (PORT=8080)
//   npm run phone:down   stop it
// Listens on every network this computer is on; only index.html, style.css, js/, fonts and talk art are readable.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');

const PORT = +(process.env.PORT || 8080);
const LOCAL = `http://127.0.0.1:${PORT}`;
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const POLL_MS = 300;
const GAME_FILE = /^(index\.html|style\.css|js\/[\w-]+\.js|assets\/(portraits|scenes)\/[\w-]+\.png|assets\/fonts\/[\w-]+\.(woff2|txt))$/;

const walkAssets = root => {
  const out = [];
  for (const dir of ['portraits', 'scenes']) {
    const folder = path.join(root, 'assets', dir);
    if (!fs.existsSync(folder)) continue;
    for (const f of fs.readdirSync(folder)) if (f.endsWith('.png')) out.push(`assets/${dir}/${f}`);
  }
  return out;
};

// Changes whenever a game file does.
const versionOf = root => ['index.html', 'style.css', ...fs.readdirSync(path.join(root, 'js')).map(f => 'js/' + f), ...walkAssets(root)]
  .reduce((sum, f) => { const { mtimeMs, size } = fs.statSync(path.join(root, f)); return (sum * 31 + mtimeMs + size) % 1e12; }, 7).toFixed(4);

// Runs in the page, before the game: stands in for claude.ai's hot reload (js/main.js), so a
// battle in progress survives. The snapshot is used once; a plain refresh starts clean.
const reloader = version => `<script>{
  const loaded = ${JSON.stringify(version)}, KEY = 'ironfall-reload';
  let data, snapshot;
  try { data = JSON.parse(sessionStorage.getItem(KEY)) ?? undefined; sessionStorage.removeItem(KEY); } catch {}
  window.claude = { hot: { data, snapshot: fn => { snapshot = fn; } } };
  new EventSource('/__reload').onmessage = e => {
    if (e.data === loaded) return;
    try { sessionStorage.setItem(KEY, JSON.stringify(snapshot())); } catch (err) { console.warn('battle not kept', err); }
    location.reload();
  };
}</script>`;

function createServer(root, onDown) {
  return http.createServer((req, res) => {
    const url = req.url.split('?')[0], reply = (code, type, body) => res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    if (url === '/__reload') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      let sent, last;
      const poll = () => {
        let now;
        try { now = versionOf(root); } catch { return; } // a file is being replaced
        if (now !== sent && (now === last || !sent)) res.write(`data: ${sent = now}\n\n`); // two equal looks: saving is over
        last = now;
      };
      poll();
      const timer = setInterval(poll, POLL_MS);
      res.on('close', () => clearInterval(timer));
      return;
    }
    // Other devices can't stop it, nor can a web page: it can't send this header here.
    if (url === '/__down' && req.method === 'POST' && req.headers['x-ironfall'] && /127\.0\.0\.1$/.test(req.socket.remoteAddress)) {
      res.on('finish', onDown);
      reply(200, 'text/plain', 'ironfall');
      return;
    }
    const file = url === '/' ? 'index.html' : url.slice(1);
    try {
      if (!GAME_FILE.test(file)) throw new Error('not a game file');
      let body = fs.readFileSync(path.join(root, file));
      if (file === 'index.html') body = String(body).replace('<head>', () => '<head>' + reloader(versionOf(root)));
      const type = TYPES[path.extname(file)];
      reply(200, /^(image|font)/.test(type) ? type : type + '; charset=utf-8', body);
    } catch { reply(404, 'text/plain', 'not found'); }
  });
}

const isUp = () => fetch(LOCAL).then(async r => (await r.text()).includes('ironfall-reload'), () => false);

function printAddresses() {
  for (const { address, family, internal } of Object.values(os.networkInterfaces()).flat()) {
    if (family !== 'IPv4' || internal || address.startsWith('169.254.')) continue;
    const [a, b] = address.split('.').map(Number);
    console.log(`  http://${address}:${PORT}  ${a === 100 && b >= 64 && b < 128 ? 'Tailscale' : 'local network'}`);
  }
}

async function main(command) {
  if (command === 'run') {
    const server = createServer(path.join(__dirname, '..'), () => process.exit(0));
    server.on('error', e => { console.error(e.message); process.exit(1); });
    server.listen(PORT, '0.0.0.0');
  } else if (command === 'down') {
    if (!await isUp()) { console.log('Not running.'); return; }
    await fetch(LOCAL + '/__down', { method: 'POST', headers: { 'x-ironfall': '1' } });
    console.log('Stopped.');
  } else {
    if (!await isUp()) {
      const child = spawn(process.execPath, [__filename, 'run'], { detached: true, stdio: 'ignore' });
      child.unref();
      let dead = false;
      child.on('exit', () => { dead = true; });
      for (let i = 0; !await isUp(); i++) {
        if (dead || i > 50) { console.error(`Could not start: is port ${PORT} taken? Try PORT=8081 npm run phone`); process.exit(1); }
        await new Promise(done => setTimeout(done, 100));
      }
    }
    console.log('Iron Hunger is up; open pages reload when code changes. Stop: npm run phone:down');
    printAddresses();
  }
}

module.exports = { createServer };
if (require.main === module) main(process.argv[2]);
