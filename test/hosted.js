// The hosted layout on this computer: our own two Workers, with stand-ins for what Cloudflare gives them (the
// database, the container, the limits). The container is a Go server that is already running, or boots after a crash. Needs
// npm ci --prefix server/world. Used by accounts.test.js, battles.test.js and browser/apart.js.
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawn, spawnSync } = require('child_process');
const { root } = require('./harness');

const world = path.join(root, 'server/world');
const skipWorld = !fs.existsSync(path.join(world, 'node_modules')) && 'needs: npm ci --prefix server/world';
const skipGo = spawnSync('go', ['version']).status !== 0 && 'needs Go';
const limiter = max => { const seen = {}; return { seen, limit: async ({ key }) => ({ success: (seen[key] = (seen[key] ?? 0) + 1) <= max }) }; };

// The few calls of Cloudflare's D1 we use, over Node's SQLite, with our own tables.
function database() {
  const sqlite = new (require('node:sqlite').DatabaseSync)(':memory:');
  for (const f of fs.readdirSync(path.join(world, 'migrations')).sort()) sqlite.exec(fs.readFileSync(path.join(world, 'migrations', f), 'utf8'));
  const prepare = sql => { const s = sqlite.prepare(sql); let args = []; const q = {
    bind: (...a) => { args = a; return q; }, first: async () => s.get(...args) ?? null, all: async () => ({ results: s.all(...args) }), run: async () => s.run(...args), now: () => s.run(...args) }; return q; };
  const batch = async list => { sqlite.exec('BEGIN'); try { for (const q of list) q.now(); sqlite.exec('COMMIT'); } catch (e) { sqlite.exec('ROLLBACK'); throw e; } };
  return { sqlite, DB: { prepare, batch }, rows: table => sqlite.prepare(`SELECT * FROM ${table}`).all().map(r => ({ ...r })) };
}

const KEY = 'k'.repeat(32); // signs the seats
// The Go server, as the container runs it, on a port of its own.
async function goServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-hosted-')), bin = path.join(dir, 'server');
  const built = spawnSync('go', ['build', '-o', bin, '.'], { cwd: path.join(root, 'server') });
  if (built.status) throw new Error(String(built.stderr));
  const port = await new Promise(done => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
  const go = { dir, bin, port, log: '', boot(env) {
    go.process = spawn(bin, ['-root', root, '-addr', `127.0.0.1:${port}`, '-ip-header', 'X-Player-IP'], { env: { ...process.env, COOP_KEY: KEY, ...env } });
    go.process.stderr.on('data', d => { go.log += d; });
  }, up: async () => {
    go.boot();
    for (let i = 0; !await fetch(`http://127.0.0.1:${port}/`).then(r => r.ok, () => false); i++) { if (i > 100) throw new Error('the server did not start: ' + go.log); await new Promise(d => setTimeout(d, 50)); }
  }, crash: () => go.process.kill('SIGKILL'), close() { go.process?.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
  await go.up();
  return go;
}

// The battles' Worker (server/cloudflare/worker.mjs) in front of that server. `starts` counts how often it was woken.
globalThis.scheduler ??= require('timers/promises').scheduler; // Workers have it
let stubbed = false;
async function battleWorker(go, env) {
  if (!stubbed) require('module').registerHooks({ resolve: (name, context, next) => (name !== 'cloudflare:workers' ? next(name, context)
    : { shortCircuit: true, url: 'data:text/javascript,class Base { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export { Base as DurableObject, Base as WorkerEntrypoint };' }) });
  stubbed = true;
  const { default: worker, CoopServer, Rooms } = await import('../server/cloudflare/worker.mjs'), { gate } = await import('../server/cloudflare/gate.mjs');
  const kept = new Map([['key', KEY]]), here = url => url.replace('http://ironfall.internal', `http://127.0.0.1:${go.port}`);
  const storage = { get: async k => structuredClone(kept.get(k)), put: async (k, v) => { for (const [a, b] of typeof k === 'string' ? [[k, v]] : Object.entries(k)) kept.set(a, structuredClone(b)); } };
  const container = { running: false, images: { game: 'this one' }, start({ env }) { container.running = true; w.starts++; if (go.process.killed) go.boot(env); }, setInactivityTimeout() {},
    getTcpPort: () => ({ fetch: async (r, o) => { if (!container.running) throw new Error('The container is not running'); return typeof r === 'string' ? fetch(here(r), o) : fetch(here(r.url), { method: r.method, headers: r.headers, body: r.method === 'POST' ? await r.text() : undefined }); } }) };
  let only;
  const w = { starts: 0, container, kept, asks: [], env: { JOINS: limiter(1e9), GUESSES: limiter(1e9), COOP: { getByName: () => only }, ...env } };
  const rooms = new Rooms({}, w.env);
  w.wake = () => { only = new CoopServer({ storage, container }, {}); }; // Cloudflare puts the object to sleep when it likes: only what is stored stays
  w.wake();
  w.fetch = request => worker.fetch(request, w.env);
  w.door = async request => { // what goes on to the container: no Response for a socket here
    const passed = await gate(request, w.env, room => only.knows(room));
    if (passed instanceof Request) await only.fetch(new Request('http://ironfall.internal/style.css')); // as the socket does: starts the server if it has to
    return passed;
  };
  w.BATTLES = { seat: async ask => { w.asks.push(structuredClone(ask)); return rooms.seat(structuredClone(ask)); } };
  return w;
}

module.exports = { database, goServer, battleWorker, limiter, skipWorld, skipGo };
