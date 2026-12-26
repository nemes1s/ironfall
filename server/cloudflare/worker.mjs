// Runs the co-op server (server/*.go) in one Cloudflare container with no way out, behind gate.mjs.
import { DurableObject } from 'cloudflare:workers';
import { gate } from './gate.mjs';

const PORT = 8090, IDLE_MS = 10 * 60 * 1000; // as long as the server keeps an empty room

export class CoopServer extends DurableObject {
  async fetch(request) {
    if (!this.ctx.container.running) this.up = false;
    if (!this.up) await (this.starting ??= this.start().then(() => { this.up = true; }).finally(() => { this.starting = null; }));
    return this.ctx.container.getTcpPort(PORT).fetch(request);
  }

  async start() {
    const { container, storage } = this.ctx, image = container.images.game;
    // This object sleeps and wakes while a battle runs: only a newly deployed version may end it. Our own
    // note of what was started decides, as inspect() can spell the same image differently.
    if (container.running && await storage.get('image') !== image) await container.destroy();
    if (!container.running) {
      const key = await storage.get('key') ?? crypto.randomUUID() + crypto.randomUUID(); // signs seats, so battles outlive a restart
      await storage.put({ image, key });
      container.start({ image, instance: 'lite', enableInternet: false, env: { COOP_KEY: key } });
    }
    await container.setInactivityTimeout(IDLE_MS);
    for (let tries = 0; ; tries++) {
      if (!container.running) throw new Error('the server stopped'); // the next request starts another
      try {
        const answer = await container.getTcpPort(PORT).fetch('http://ironfall.internal/style.css', { signal: AbortSignal.timeout(1000) });
        await answer.body?.cancel();
        if (answer.ok) return;
      } catch {}
      if (tries >= 50) throw new Error('the server did not start');
      await scheduler.wait(200);
    }
  }
}

export default {
  async fetch(request, env) {
    const inside = await gate(request, env);
    if (inside instanceof Response) return inside;
    try {
      const answer = await env.COOP.getByName('only').fetch(inside); // one: rooms live in its memory
      if (answer.status === 101) return answer;
      const sent = new Response(answer.body, answer);
      sent.headers.set('strict-transport-security', 'max-age=31536000');
      return sent;
    } catch (e) {
      console.error(e); // the visitor learns nothing
      return new Response('starting, try again', { status: 503, headers: { 'retry-after': '5' } });
    }
  },
};
