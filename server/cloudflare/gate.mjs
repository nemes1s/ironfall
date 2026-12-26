// The only way into the hosted co-op server. Everything not named here is refused, before the
// container hears of it. Tests: test/gate.test.js.

const GAME = /^\/(index\.html|style\.css|js\/[\w-]+\.js)?$/;
const SOCKET = ['upgrade', 'connection', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions'];
const INSIDE = 'http://ironfall.internal'; // the container's name for itself; it exists nowhere else
const MIN_PASSWORD = 16;

const refuse = (status, text) => new Response(text, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

// One home has a whole /64 of IPv6 addresses, so that counts as one player's address.
function home(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::').map(s => s.split(':').filter(Boolean));
  const all = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return all.slice(0, 4).join(':') + '::';
}

const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).join();

// The request to pass to the container, or the Response that refuses it.
export async function gate(request, env) {
  const { pathname, origin } = new URL(request.url), { method, headers } = request;
  const what = method === 'POST' && pathname === '/rooms' ? 'CREATES'
    : method === 'GET' && pathname === '/ws' && headers.get('upgrade')?.toLowerCase() === 'websocket' ? 'JOINS'
    : (method === 'GET' || method === 'HEAD') && GAME.test(pathname) ? 'VISITS' : null;
  if (!what) return refuse(404, 'not found');
  if (what !== 'VISITS' && headers.get('origin') !== origin) return refuse(403, 'forbidden');

  const player = home(headers.get('cf-connecting-ip') ?? 'unknown');
  if (!(await env[what].limit({ key: player })).success) return refuse(429, 'slow down');

  if (what === 'CREATES') {
    const password = env.CREATOR_PASSWORD ?? '';
    if (password.length < MIN_PASSWORD) return refuse(503, 'no creator password is set');
    // Digests, so the time a comparison takes says nothing about the password.
    if (+(headers.get('content-length') ?? 0) > 1000 || await digest(await request.text()) !== await digest(password)) return refuse(401, 'wrong password');
  }
  const on = new Headers({ 'x-player-ip': player });
  if (what === 'JOINS') for (const h of SOCKET) if (headers.has(h)) on.set(h, headers.get(h));
  if (what !== 'VISITS') on.set('origin', INSIDE); // checked above; the server compares it with its own name
  return new Request(INSIDE + pathname, { method, headers: on });
}
