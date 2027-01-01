// Runs the co-op server (server/*.go) in one Cloudflare container with no way out, behind gate.mjs.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { gate, INSIDE } from './gate.mjs';

const PORT = 8090, IDLE_MS = 10 * 60 * 1000; // as long as the server keeps an empty room
const KNOWN_MS = 7 * 24 * 60 * 60 * 1000; // a page left open this long is still told that its battle is gone
const KEYS_MS = 12 * 60 * 60 * 1000; // as long as a seat key is good (seatKeyLife in server/main.go)

// How a player is noted, as in server/main.go (mark): not by name.
const mark = async (key, name) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key + ':' + name)))].map(b => b.toString(16).padStart(2, '0')).join('');

export class CoopServer extends DurableObject {
  async fetch(request) {
    if (!this.ctx.container.running) {
      const { pathname } = new URL(request.url); // these two never wake it
      if (pathname === '/awake') return new Response(null, { status: 204 });
      if (pathname === '/status') return new Response('Nobody is playing. The server is asleep.\n', { headers: { 'cache-control': 'no-store' } });
    }
    return this.inside(request);
  }

  async inside(request) {
    if (!this.ctx.container.running) this.up = false; // it went to sleep, or died
    if (!this.up) await (this.starting ??= this.start().then(() => { this.up = true; }).finally(() => { this.starting = null; }));
    return this.ctx.container.getTcpPort(PORT).fetch(request);
  }

  // `open` a room, a key to a `seat`, `ask` about one, or the player is `out` or has to `leave`: { t, token, name, at,
  // duel }, answered by seatForAccount in server/main.go. Only opening wakes the server: asleep, it has no rooms.
  // The claim is noted first: a seat key from before it must not come back to life with the server.
  // One at a time: a question that overtakes the opening of a room would hear that there is no battle.
  seat(ask) { return this.line = Promise.resolve(this.line).catch(() => {}).then(() => this.pass(ask)); }
  async pass(ask) {
    if (ask.t !== 'ask') await this.note('given', await mark(await this.key(), ask.name), ask.at, KEYS_MS);
    if (ask.t === 'open') await this.note('rooms', ask.token, Date.now(), KNOWN_MS);
    else if (!this.ctx.container.running) return { code: 'gone' };
    return (await this.inside(new Request(INSIDE + '/seat', { method: 'POST', body: JSON.stringify(ask) }))).json();
  }
  // What outlives the server, as name -> time: the `rooms` opened, and the seats `given`: each player's latest claim.
  kept(what) { return (this.memory ??= {})[what] ??= this.ctx.storage.get(what).then(all => all ?? {}); }
  async note(what, name, at, lasts) {
    const all = await this.kept(what);
    all[name] = Math.max(at, all[name] ?? 0);
    for (const old in all) if (all[old] < Date.now() - lasts) delete all[old];
    await this.ctx.storage.put(what, all);
  }
  async knows(room) { const all = await this.kept('rooms'); return Object.hasOwn(all, room) && all[room] > Date.now() - KNOWN_MS; }
  // ponytail: the newest 1000 claims, as one setting of a process holds 128 kB. More players in 12 hours: hand them over in a request.
  async given() { return Object.fromEntries(Object.entries(await this.kept('given')).sort((a, b) => b[1] - a[1]).slice(0, 1000)); }
  // Signs the seats, so battles outlive a restart.
  key() {
    return this.signing ??= this.ctx.storage.get('key').then(async had => {
      const key = had ?? crypto.randomUUID() + crypto.randomUUID();
      if (!had) await this.ctx.storage.put('key', key);
      return key;
    });
  }

  async start() {
    const { container, storage } = this.ctx, image = container.images.game;
    // This object sleeps and wakes while a battle runs: only a newly deployed version may end it. Our own
    // note of what was started decides, as inspect() can spell the same image differently.
    if (container.running && await storage.get('image') !== image) await container.destroy();
    if (!container.running) {
      await storage.put('image', image);
      container.start({ image, instance: { vcpu: 1, memoryMib: 512, diskMb: 2000 }, enableInternet: false, env: { COOP_KEY: await this.key(), COOP_GIVEN: JSON.stringify(await this.given()) } });
    }
    await container.setInactivityTimeout(IDLE_MS);
    for (let tries = 0; ; tries++) {
      if (!container.running) throw new Error('the server stopped'); // the next request starts another
      try {
        const answer = await container.getTcpPort(PORT).fetch(INSIDE + '/style.css', { signal: AbortSignal.timeout(1000) });
        await answer.body?.cancel();
        if (answer.ok) return;
      } catch {}
      if (tries >= 50) throw new Error('the server did not start');
      await scheduler.wait(200);
    }
  }
}

const only = env => env.COOP.getByName('only'); // one: rooms live in its memory

// For the page's Worker alone, over its service binding (wrangler.world.jsonc): no address leads here.
export class Rooms extends WorkerEntrypoint {
  seat(ask) { return only(this.env).seat(ask); }
}

export default {
  async fetch(request, env) {
    const inside = await gate(request, env, room => only(env).knows(room));
    if (inside instanceof Response) return inside;
    try {
      return await only(env).fetch(inside);
    } catch (e) {
      console.error(e); // the visitor learns nothing
      return new Response('starting, try again', { status: 503, headers: { 'retry-after': '5' } });
    }
  },
};
