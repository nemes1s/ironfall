// The only way into the hosted co-op server. Everything not named here is refused, before the
// container hears of it. The game's own files are another Worker's (wrangler.world.jsonc). Tests: test/gate.test.js.

const SOCKET = ['upgrade', 'connection', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions'];
export const INSIDE = 'http://ironfall.internal'; // the container's name for itself; it exists nowhere else
const MIN_PASSWORD = 16;

const refuse = (status, text) => new Response(text, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

// One home has a whole /64 of IPv6 addresses, so that counts as one player's address.
export function home(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::').map(s => s.split(':').filter(Boolean));
  const all = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return all.slice(0, 4).join(':') + '::';
}

const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).join();

// HTTP sign-in, for the status page: any user name, a password of its own. Null if there is none to read.
function basicPassword(header) {
  try {
    const [, code] = /^Basic (.+)$/i.exec(header), text = new TextDecoder().decode(Uint8Array.from(atob(code), c => c.charCodeAt(0)));
    return text.includes(':') ? text.slice(text.indexOf(':') + 1) : null;
  } catch { return null; }
}
function signIn() {
  const r = refuse(401, 'sign in with any name and the status password');
  r.headers.set('www-authenticate', 'Basic realm="Iron Hunger status", charset="UTF-8"');
  return r;
}

// The request to pass to the container, or the Response that refuses it. `opened` says whether the page's own
// Worker opened a room: nobody else can (Rooms in worker.mjs).
export async function gate(request, env, opened) {
  const { pathname, origin, searchParams } = new URL(request.url), { method, headers } = request;
  const what = method === 'GET' && pathname === '/ws' && headers.get('upgrade')?.toLowerCase() === 'websocket' ? 'JOINS'
    : method === 'POST' && pathname === '/awake' ? 'JOINS'
    : method === 'GET' && pathname === '/status' ? 'GUESSES' : null;
  // The game lived here once. Not while its own address still leads here: that would go in circles.
  if (method === 'GET' && /^\/(index\.html)?$/.test(pathname) && env.SITE && env.SITE !== origin) return Response.redirect(env.SITE + '/', 302);
  if (!what) return refuse(404, 'not found');
  const status = pathname === '/status', given = status && basicPassword(headers.get('authorization'));
  if (status && given === null) return signIn(); // read only and typed into the address bar, which sends no origin
  if (!status && headers.get('origin') !== env.SITE) return refuse(403, 'forbidden');

  const player = home(headers.get('cf-connecting-ip') ?? 'unknown');
  if (!(await env[what].limit({ key: player })).success) return refuse(429, 'slow down');

  if (status) {
    const password = env.STATUS_PASSWORD ?? '';
    if (password.length < MIN_PASSWORD) return refuse(503, 'no password is set');
    if (await digest(given) !== await digest(password)) return signIn(); // digests, so the time it takes says nothing about the password
  }
  if (pathname === '/ws' && !await opened(searchParams.get('room') ?? '')) return refuse(404, 'no such battle');
  const on = new Headers({ 'x-player-ip': player, origin: INSIDE }); // origin checked above; the server compares it with its own name
  if (pathname === '/ws') for (const h of SOCKET) if (headers.has(h)) on.set(h, headers.get(h));
  return new Request(INSIDE + pathname, { method, headers: on });
}
