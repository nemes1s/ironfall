// Runs the co-op server (server/*.go) in one Cloudflare container with no way out, behind gate.mjs.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { gate, INSIDE } from './gate.mjs';

const PORT = 8090, IDLE_MS = 10 * 60 * 1000; // as long as the server keeps an empty room
const KNOWN_MS = 7 * 24 * 60 * 60 * 1000; // a page left open this long is still told that its battle is gone

export class CoopServer extends DurableObject {
  async fetch(request) {
    if (!this.ctx.container.running) {
      this.up = false;
      const { pathname } = new URL(request.url); // these two never wake it
      if (pathname === '/awake') return new Response(null, { status: 204 });
      if (pathname === '/status') return new Response('Nobody is playing. The server is asleep.\n', { headers: { 'cache-control': 'no-store' } });
    }
    return this.inside(request);
  }

  async inside(request) {
    if (!this.up) await (this.starting ??= this.start().then(() => { this.up = true; }).finally(() => { this.starting = null; }));
    return this.ctx.container.getTcpPort(PORT).fetch(request);
  }

  // `open` a room, a key to a `seat`, or `ask` about one: { t, token, name, duel }, answered by seatForAccount in
  // server/main.go. Only opening wakes the server: asleep, it has no rooms.
  async seat(ask) {
    if (ask.t === 'open') await this.ctx.storage.put('rooms', { ...await this.rooms(), [ask.token]: Date.now() });
    else if (!this.ctx.container.running) return { code: 'gone' };
    return (await this.inside(new Request(INSIDE + '/seat', { method: 'POST', body: JSON.stringify(ask) }))).json();
  }
  async rooms() { return Object.fromEntries(Object.entries(await this.ctx.storage.get('rooms') ?? {}).filter(([, at]) => at > Date.now() - KNOWN_MS)); }
  async knows(room) { return Object.hasOwn(await this.rooms(), room); }

  async start() {
    const { container, storage } = this.ctx, image = container.images.game;
    // This object sleeps and wakes while a battle runs: only a newly deployed version may end it. Our own
    // note of what was started decides, as inspect() can spell the same image differently.
    if (container.running && await storage.get('image') !== image) await container.destroy();
    if (!container.running) {
      const key = await storage.get('key') ?? crypto.randomUUID() + crypto.randomUUID(); // signs seats, so battles outlive a restart
      await storage.put({ image, key });
      container.start({ image, instance: { vcpu: 1, memoryMib: 512, diskMb: 2000 }, enableInternet: false, env: { COOP_KEY: key } });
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
