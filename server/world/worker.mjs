// The page's Worker. The game's files are static and never come here (wrangler.world.jsonc); this is the accounts API.
import { api, sweep } from './api.mjs';

export default {
  async fetch(request, env) {
    try { return await api(request, env); }
    catch (e) {
      console.error(e); // the visitor learns nothing
      return new Response('{"error":"broken"}', { status: 500, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
  },
  scheduled: (event, env) => sweep(env),
};
