// Surface operations: a 14-day march over a hex map of one world. Rules only; the screen is
// surface-view.js. Ground is rebuilt from seed + world; the save keeps borders and the march.
// Every draw comes from seededRandom, so the battle stream is never touched.

const SURF = {
  cols: 14, rows: 14, districts: 8,
  days: 14, moves: 6, dryMoves: 3, supply: 5, battleSupply: 1, alertMax: 5, alertEvery: 4,
  withdraw: 2, camp: 3, campHeal: 0.15, campCap: 0.8, dryFloor: 0.15,
  jobs: 3, battles: 5, rest: 1, slack: 3, near: 5, far: 12,
  wear: 0.8, regroup: 3, seize: 6, reserve: 2, skirmishPay: 0.3, skirmishStanding: 3,
  ally: 12, patron: 24, income: 30, incomeCap: 150,
  repair: 0.6, patch: 0.2, trade: 0.85, scrap: 14, dig: 0.5,
  event: 0.3, push: 0.22, fine: 0.2, fineCap: 800,
};

// cost: moves to enter (none = impassable). high: grants intel. biome/layouts go to generateMission.
const SURF_TERRAIN = {
  road:     { name: 'Road', cost: 0.5, lift: 1, layouts: ['grid', 'steppe'], shape: 'long' },
  plains:   { name: 'Open ground', cost: 1, lift: 1, layouts: ['steppe', 'crater'] },
  slag:     { name: 'Slag fields', cost: 1, lift: 1, biome: 'foundry', layouts: ['grid', 'crater'] },
  hills:    { name: 'Ridge', cost: 1.5, lift: 2, high: true, biome: 'crags', layouts: ['spine', 'badlands'] },
  forest:   { name: 'Forest', cost: 2, lift: 1, biome: 'woods', layouts: ['glades', 'delta'], shape: 'ambush' },
  marsh:    { name: 'Marsh', cost: 2, lift: 0.6, biome: 'marsh', layouts: ['delta', 'archipelago'] },
  shore:    { name: 'Shore', cost: 1, lift: 0.8, biome: 'coast', layouts: ['coastline', 'delta'] },
  mountain: { name: 'Mountains', cost: 3, lift: 3, high: true, biome: 'crags', layouts: ['canyonlands', 'spine'], shape: 'push' },
  ford:     { name: 'Ford', cost: 2, lift: 0.4, layouts: ['delta', 'archipelago'], shape: 'push' },
  water:    { name: 'Deep water', lift: 0, layouts: [] },
};

// Shares of the land per biome.
const SURF_BIOMES = {
  dust:    { base: 'plains', mountain: 0.06, hills: 0.14, forest: 0.06, marsh: 0.03, lakes: 0.03 },
  crags:   { base: 'plains', mountain: 0.16, hills: 0.24, forest: 0.08, marsh: 0.02, lakes: 0.02 },
  marsh:   { base: 'plains', mountain: 0.02, hills: 0.06, forest: 0.14, marsh: 0.3, lakes: 0.1 },
  woods:   { base: 'plains', mountain: 0.04, hills: 0.1, forest: 0.4, marsh: 0.06, lakes: 0.04 },
  foundry: { base: 'slag', mountain: 0.08, hills: 0.16, forest: 0.04, marsh: 0.03, lakes: 0.03 },
  coast:   { base: 'plains', mountain: 0.04, hills: 0.1, forest: 0.14, marsh: 0.08, lakes: 0.04, sea: true },
};

const SURF_FORCES = {
  patrol: { name: 'Patrol', steps: 1, risk: 'low', force: 0.8, toll: 200, jobs: ['hunt', 'sweep'] },
  column: { name: 'Column', steps: 1, risk: 'mid', force: 1.05, toll: 300, jobs: ['sweep', 'hunt'] },
  hunter: { name: 'Hunters', steps: 2, risk: 'mid', force: 1, toll: 450, jobs: ['sweep', 'bounty'], hunts: true },
};

const SURF_SITES = {
  town:  { name: 'Town', mark: 'T', known: true },
  wreck: { name: 'Wreck', mark: 'W', once: true },
  ruins: { name: 'Ruins', mark: 'R', once: true, guard: { template: 'cache', risk: 'mid', force: 1, shape: 'push', layouts: ['crater'] } },
  depot: { name: 'Depot', mark: 'S', once: true, known: true, guard: { template: 'raid', risk: 'low', force: 0.9, shape: 'push', layouts: ['grid'] } },
};

const SURF_DOCTRINE = { tank: 'hammer', brute: 'hammer', raider: 'swarm', viper: 'standoff', hawk: 'standoff', jammer: 'standoff' };
const SURF_PLACES = ['Cinder', 'Harrow', 'Vell', 'Marrow', 'Tallow', 'Brack', 'Ossery', 'Kettle', 'Gannet', 'Sorrow', 'Pike', 'Lumen', 'Drover', 'Ember'];
const SURF_TOWNS = ['Ansel', 'Brine', 'Corran', 'Dunmore', 'Esker', 'Fallow', 'Grist', 'Hob', 'Ivers', 'Jessop', 'Keld', 'Larch', 'Mott', 'Nettle'];
const SURF_GROUNDS = ['Reach', 'Fold', 'March', 'Basin', 'Shelf', 'Verge', 'Hollow', 'Span'];

// fx: credits, supply, alert, moves, heal (share; negative hurts), standing (with the speaker),
// reveal, scrap, part. `odds` + `miss` make a gamble. The last choice is always free.
const SURF_EVENTS = {
  convoy: { title: 'Stranded convoy', who: 'crew', line: 'Our haulers threw their tracks in the cut. Tow us out and we split the cargo.',
    choices: [
      { label: 'Tow them out · 3 moves, +250 cr', fx: { moves: -3, credits: 250 }, done: 'The haulers paid in full.' },
      { label: 'Strip the cargo · +3 supply, +1 alert', fx: { supply: 3, alert: 1 }, done: 'You took their stores. Someone saw.' },
      { label: 'March on', fx: {}, done: 'You left the convoy behind.' }] },
  deserter: { title: 'A deserter', who: 'crew', line: 'I walked the picket lines for a year. Pay my passage and the whole front is yours.',
    choices: [
      { label: 'Buy the charts · 150 cr', fx: { credits: -150, reveal: 99 }, done: 'The deserter charted the front.' },
      { label: 'Hand them over · +6 standing', fx: { standing: 6 }, done: 'The garrison remembered the favour.' },
      { label: 'Send them away', fx: {}, done: 'The deserter slipped off.' }] },
  quartermaster: { title: 'Quartermaster', who: 'faction', line: 'We have crates to spare and no questions. Cash only.',
    choices: [
      { label: 'Buy stores · 120 cr, +3 supply', fx: { credits: -120, supply: 3 }, done: 'Stores loaded.' },
      { label: 'Hire their fitters · 200 cr, patch lance', fx: { credits: -200, heal: 0.2 }, done: 'Fitters patched the lance.' },
      { label: 'Decline', fx: {}, done: 'You declined the offer.' }] },
  cache: { title: 'Buried cache', who: 'crew', line: 'That hatch has a charge on it. Could be worth a fortune. Could take a leg off.',
    choices: [
      { label: 'Force the hatch · risky', odds: 0.6, fx: { part: 1, scrap: 8 }, done: 'The cache held a working module.',
        miss: { heal: -0.12, alert: 1 }, missed: 'The charge blew. Armour scorched.' },
      { label: 'Mark it and move on', fx: {}, done: 'You left the cache sealed.' }] },
  storm: { title: 'Storm front', who: 'crew', line: 'Grit thick enough to strip paint. We can dig in or push through blind.',
    choices: [
      { label: 'Dig in · 3 moves, −1 alert', fx: { moves: -3, alert: -1 }, done: 'The storm covered your tracks.' },
      { label: 'Push through · lance takes wear', fx: { heal: -0.06 }, done: 'Grit scoured the lance.' }] },
  envoy: { title: 'Field envoy', who: 'faction', line: 'Carry a sealed case past the lines. We pay, and we will remember who carried it.',
    choices: [
      { label: 'Carry it · +150 cr, +4 standing, +1 alert', fx: { credits: 150, standing: 4, alert: 1 }, done: 'The case was delivered.' },
      { label: 'Ask for fuel instead · +2 supply', fx: { supply: 2, moves: -2 }, done: 'Fuel drums handed over.' },
      { label: 'Refuse', fx: {}, done: 'The envoy rode off.' }] },
  scavengers: { title: 'Scavenger camp', who: 'crew', line: 'Plenty of plate here, merc. Help us shift the hull and take your cut.',
    choices: [
      { label: 'Help shift it · 2 moves, scrap', fx: { moves: -2, scrap: 12 }, done: 'You hauled off a load of scrap.' },
      { label: 'Trade for rumours · 60 cr', fx: { credits: -60, reveal: 6 }, done: 'Scavengers sketched the country ahead.' },
      { label: 'Keep moving', fx: {}, done: 'You passed the camp.' }] },
};

// ---- Grid: pointy-top hexes, odd rows shifted right -------------------------------
const surfIdx = (c, r) => (c < 0 || r < 0 || c >= SURF.cols || r >= SURF.rows) ? -1 : r * SURF.cols + c;
// Neighbours clockwise from east.
const SURF_STEPS = [[[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]], [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]]];
const SURF_RING = Array.from({ length: SURF.cols * SURF.rows }, (_, i) => {
  const c = i % SURF.cols, r = Math.floor(i / SURF.cols);
  return SURF_STEPS[r & 1].map(([dc, dr]) => surfIdx(c + dc, r + dr));
});
const SURF_NEAR = SURF_RING.map(ring => ring.filter(n => n >= 0));
const surfNear = i => SURF_NEAR[i] ?? [];
const surfXY = i => { const c = i % SURF.cols, r = Math.floor(i / SURF.cols); return [c + (r & 1) * 0.5, r * 0.866]; };
function surfDist(a, b) {
  const cube = i => { const r = Math.floor(i / SURF.cols), q = i % SURF.cols - (r - (r & 1)) / 2; return [q, r]; };
  const [q1, r1] = cube(a), [q2, r2] = cube(b);
  return (Math.abs(q1 - q2) + Math.abs(r1 - r2) + Math.abs(q1 + r1 - q2 - r2)) / 2;
}
const surfPick = (rand, list) => list[Math.floor(rand() * list.length)];

// ---- Ground -------------------------------------------------------------------------
let surfMaps = {};
const surfForget = () => { surfMaps = {}; };

function surfNoise(rand, scale) {
  const w = Math.ceil(SURF.cols / scale) + 2, grid = Array.from({ length: w * (Math.ceil(SURF.rows / scale) + 2) }, () => rand());
  const ease = t => t * t * (3 - 2 * t);
  return (c, r) => {
    const x = c / scale, y = r / scale, i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j);
    const at = (a, b) => grid[(j + b) * w + i + a];
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
}

function surfFactions(world) {
  const w = worldById(world), rand = seededRandom(hashSeed(campaign.seed, world, 'powers'));
  const ids = [];
  const add = id => { const k = FACTIONS[id]?.kind; if (k && k !== 'empire' && k !== 'covenant' && id !== w.holder && !ids.includes(id)) ids.push(id); };
  for (const id of Object.keys(FACTIONS)) if (FACTIONS[id].home === world) add(id);
  for (const o of WORLDS) if (adjacent(world, o.id)) {
    add(o.holder);
    for (const id of Object.keys(FACTIONS)) if (FACTIONS[id].kind === 'minor' && FACTIONS[id].home === o.id) add(id);
  }
  const out = [w.holder], want = ids.length > 2 && rand() < 0.75 ? 3 : 2;
  while (out.length < want && ids.length) out.push(ids.splice(Math.floor(rand() * ids.length), 1)[0]);
  if (out.length < 2) out.push(w.holder === 'unsworn' ? 'kade' : 'unsworn');
  return out;
}

function surfMap(world = campaign.world) {
  const key = campaign.seed + ':' + world;
  return surfMaps[key] ??= surfBuild(world);
}

function surfBuild(world) {
  const rand = seededRandom(hashSeed(campaign.seed, world, 'surface'));
  const biome = WORLD_BIOMES[world] ?? 'dust', mix = SURF_BIOMES[biome] ?? SURF_BIOMES.dust;
  const { cols, rows } = SURF, n = cols * rows;
  const field = () => { const a = surfNoise(rand, 4), b = surfNoise(rand, 2); return (c, r) => a(c, r) * 0.7 + b(c, r) * 0.3 + rand() * 0.06; };
  const high = field(), wet = field(), edge = surfNoise(rand, 3);
  const cells = Array.from({ length: n }, (_, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    const rimless = c > 0 && r > 0 && c < cols - 1 && r < rows - 1;
    return { c, r, t: mix.base, d: 0, h: high(c, r), w: wet(c, r) - (rimless ? 0 : 0.12), v: rand() };
  });
  const all = cells.map((_, i) => i);
  const byHeight = [...all].sort((a, b) => cells[b].h - cells[a].h);
  const cut = share => Math.round(share * n);
  byHeight.slice(0, cut(mix.mountain)).forEach(i => { cells[i].t = 'mountain'; });
  byHeight.slice(cut(mix.mountain), cut(mix.mountain + mix.hills)).forEach(i => { cells[i].t = 'hills'; });
  const low = all.filter(i => cells[i].t === mix.base).sort((a, b) => cells[b].w - cells[a].w);
  let k = 0;
  for (const [t, share] of [['water', mix.lakes], ['marsh', mix.marsh], ['forest', mix.forest]])
    for (let j = 0; j < cut(share) && k < low.length; j++) cells[low[k++]].t = t;

  // One river from the north edge to the south, with fords.
  const river = [];
  let rc = 5 + Math.floor(rand() * (cols - 10));
  for (let r = 0; r < rows; r++) {
    river.push(surfIdx(rc, r));
    const drift = rand();
    if (drift < 0.25 && rc > 4) { rc--; river.push(surfIdx(rc, r)); } else if (drift > 0.75 && rc < cols - 5) { rc++; river.push(surfIdx(rc, r)); }
  }
  for (const i of river) cells[i].t = 'water';
  const fords = [0.15, 0.5, 0.82].map(k => Math.floor(rows * k + rand() * 2));
  for (const r of fords) for (const i of river) if (cells[i].r === r) cells[i].t = 'ford';
  if (mix.sea) {
    const east = rand() < 0.5;
    for (const cell of cells) {
      const depth = 1.2 + edge(0, cell.r) * 2, from = east ? cols - 1 - cell.c : cell.c;
      if (from < depth - 0.8) cell.t = 'water';
      else if (from < depth + 0.6 && cell.t !== 'water' && cell.t !== 'ford') cell.t = 'shore';
    }
  }
  for (const cell of cells) { delete cell.h; delete cell.w; }

  const map = { world, biome, cells, sites: [], landings: [], seats: [], links: [], factions: surfFactions(world) };
  const open = i => cells[i].t !== 'water';
  // Keep the largest stretch of land; drown the rest.
  const seen = new Set(); let main = [];
  for (const i of all) {
    if (!open(i) || seen.has(i)) continue;
    const part = [i]; seen.add(i);
    for (let j = 0; j < part.length; j++) for (const o of SURF_NEAR[part[j]]) if (open(o) && !seen.has(o)) { seen.add(o); part.push(o); }
    if (part.length > main.length) main = part;
  }
  const land = new Set(main);
  for (const i of all) if (!land.has(i)) cells[i].t = 'water';
  const ground = [...main].sort((a, b) => a - b).filter(i => cells[i].t !== 'ford');

  // Spread points apart: the best of a few random draws.
  const spread = (count, taken, pool, ok = () => true) => {
    const out = [];
    for (let j = 0; j < count; j++) {
      let best = -1, score = -1;
      for (let tries = 0; tries < 40; tries++) {
        const i = surfPick(rand, pool);
        if (!ok(i) || taken.includes(i) || out.includes(i)) continue;
        const s = Math.min(99, ...[...taken, ...out].map(o => surfDist(o, i)));
        if (s > score) { score = s; best = i; }
      }
      if (best < 0) best = pool.find(i => !taken.includes(i) && !out.includes(i));
      out.push(best);
    }
    return out;
  };

  // Districts grow from seats ordered west to east, so each power holds one side.
  const inner = ground.filter(i => cells[i].c > 0 && cells[i].c < cols - 1 && cells[i].r > 0 && cells[i].r < rows - 1);
  map.seats = spread(SURF.districts, [], inner.length > 40 ? inner : ground).sort((a, b) => cells[a].c - cells[b].c || a - b);
  const owner = new Array(n).fill(-1), queue = [...map.seats];
  map.seats.forEach((s, d) => { owner[s] = d; });
  for (let j = 0; j < queue.length; j++) for (const o of SURF_NEAR[queue[j]]) if (owner[o] < 0) { owner[o] = owner[queue[j]]; queue.push(o); }
  all.forEach(i => { cells[i].d = owner[i]; });
  map.links = map.seats.map(() => []);
  for (const i of main) for (const o of SURF_NEAR[i]) {
    const a = owner[i], b = owner[o];
    if (a !== b && land.has(o) && !map.links[a].includes(b)) map.links[a].push(b);
  }

  const flat = i => !['mountain', 'water', 'ford'].includes(cells[i].t);
  const rim = ground.filter(i => flat(i) && (cells[i].c <= 3 || cells[i].c >= cols - 4 || cells[i].r <= 1 || cells[i].r >= rows - 2)
    && SURF_NEAR[i].filter(open).length >= 3);
  map.landings = spread(3, [], rim.length >= 12 ? rim : ground.filter(flat));
  for (const i of map.landings) cells[i].t = mix.base;

  const names = [...SURF_PLACES], towns = [...SURF_TOWNS];
  const place = (from = towns) => from.splice(Math.floor(rand() * from.length), 1)[0];
  map.names = map.seats.map(() => `${place(names)} ${surfPick(rand, SURF_GROUNDS)}`);
  const taken = [...map.landings];
  const add = (kind, at, extra = {}) => {
    taken.push(at);
    if (cells[at].t === 'mountain' || cells[at].t === 'marsh') cells[at].t = mix.base;
    map.sites.push({ id: map.sites.length, kind, at, name: place(), ...extra });
  };
  // Starting borders: the holder takes the west or east end.
  const shares = map.factions.length === 3 ? [4, 2, 2] : [4, 4];
  const order = map.seats.map((_, d) => d);
  if (rand() < 0.5) order.reverse();
  map.start = [];
  let at = 0;
  shares.forEach((count, slot) => { for (let j = 0; j < count; j++) map.start[order[at++]] = slot; });
  const free = i => !taken.some(o => surfDist(o, i) < 2);
  const spot = pool => { const ok = pool.filter(i => free(i) && flat(i)); return ok.length ? surfPick(rand, ok) : ground.find(i => !taken.includes(i)); };
  map.factions.forEach((_, slot) => {
    const home = ground.filter(i => map.start[owner[i]] === slot);
    add('depot', spot(home), { slot });
    add('town', spot(home));
  });
  if (map.factions.length === 2) add('town', spot(ground));
  for (let j = 0; j < 4; j++) add('wreck', spot(ground));
  const wild = ground.filter(i => map.landings.every(l => surfDist(l, i) > 4));
  for (let j = 0; j < 2; j++) add('ruins', spot(wild.length > 20 ? wild : ground));

  // Roads join towns and depots.
  const hubs = map.sites.filter(s => s.kind === 'town' || s.kind === 'depot').map(s => s.at);
  const joined = [hubs[0]], rest = hubs.slice(1);
  while (rest.length) {
    let pair = null;
    for (const a of joined) for (const b of rest) if (!pair || surfDist(a, b) < surfDist(...pair)) pair = [a, b];
    const tree = surfSearch(map, pair[0], i => cells[i].t === 'water' ? Infinity : cells[i].t === 'road' ? 0.4 : SURF_TERRAIN[cells[i].t].cost + cells[i].v * 0.3);
    for (const i of [pair[0], ...surfTrace(tree, pair[1])]) if (cells[i].t !== 'ford') cells[i].t = 'road';
    joined.push(pair[1]); rest.splice(rest.indexOf(pair[1]), 1);
  }
  map.siteAt = {};
  for (const s of map.sites) map.siteAt[s.at] = s;
  return map;
}

// Dijkstra over the grid. `cost(i)` is the price of entering i.
function surfSearch(map, from, cost, limit = Infinity) {
  const dist = new Array(map.cells.length).fill(Infinity), prev = new Array(map.cells.length).fill(-1);
  const open = [from], done = new Set();
  dist[from] = 0;
  while (open.length) {
    let b = 0;
    for (let j = 1; j < open.length; j++) if (dist[open[j]] < dist[open[b]]) b = j;
    const i = open.splice(b, 1)[0];
    if (done.has(i)) continue;
    done.add(i);
    for (const o of SURF_NEAR[i]) {
      const d = dist[i] + cost(o);
      if (d < dist[o] && d <= limit) { dist[o] = d; prev[o] = i; open.push(o); }
    }
  }
  return { dist, prev, from };
}
function surfTrace(tree, to) {
  if (tree.dist[to] === Infinity) return [];
  const path = [];
  for (let i = to; i !== tree.from; i = tree.prev[i]) path.unshift(i);
  return path;
}

// ---- Save ---------------------------------------------------------------------------
const surfBlank = () => ({ worlds: {}, op: null, last: null });
const surfState = () => campaign.surface ??= surfBlank();
const surfOp = () => (mode === 'run' && campaign?.surface?.op) || null;

function surfMigrate(r) {
  const s = r.surface && typeof r.surface === 'object' ? r.surface : surfBlank();
  const worlds = {};
  for (const [id, w] of Object.entries(s.worlds || {})) {
    const ok = worldById(id) && Array.isArray(w?.factions) && w.factions.length >= 2 && w.factions.every(f => FACTIONS[f])
      && Array.isArray(w.own) && w.own.length === SURF.districts && w.own.every(f => w.factions.includes(f));
    if (!ok) continue;
    worlds[id] = { factions: w.factions, own: w.own, holder: FACTIONS[w.holder] ? w.holder : worldById(id).holder,
      cleared: Array.isArray(w.cleared) ? w.cleared : [], helped: w.helped || {}, ops: w.ops || 0 };
  }
  let op = s.op;
  const cell = i => Number.isInteger(i) && i >= 0 && i < SURF.cols * SURF.rows;
  if (!op || op.world !== r.world || !worlds[op.world] || !cell(op.at) || !cell(op.drop) || !Array.isArray(op.jobs) || !Array.isArray(op.forces)) op = null;
  else {
    const fill = { goal: null, contact: null, event: null, scout: -1, debt: 0, log: [], used: [], draws: 0, next: 100, battles: 0, won: 0, earned: 0, prev: op.at };
    for (const k in fill) if (op[k] === undefined) op[k] = fill[k];
    if (typeof op.seen !== 'string' || op.seen.length !== SURF.cols * SURF.rows) op.seen = '0'.repeat(SURF.cols * SURF.rows);
    if (op.event && !SURF_EVENTS[op.event]) op.event = null;
    if (op.contact && !op.forces.some(f => f.id === op.contact)) op.contact = null;
  }
  if (!op && r.contract?.surface) r.contract = null;
  r.surface = { worlds, op, last: s.last || null };
  return r;
}

const worldHolder = id => campaign?.surface?.worlds?.[id]?.holder ?? worldById(id)?.holder;

function surfWorld(world = campaign.world) {
  const all = surfState().worlds;
  if (!all[world]) {
    const m = surfMap(world);
    all[world] = { factions: [...m.factions], own: m.start.map(slot => m.factions[slot]), holder: worldById(world).holder, cleared: [], helped: {}, ops: 0 };
  }
  return all[world];
}

const surfCost = i => SURF_TERRAIN[surfMap().cells[i]?.t]?.cost ?? Infinity;
const surfOwner = i => surfWorld().own[surfMap().cells[i].d];
const surfSiteAt = i => surfMap().siteAt[i];
const surfCleared = s => surfWorld().cleared.includes(s.id);
const surfClear = s => { if (!surfCleared(s)) surfWorld().cleared.push(s.id); };
const surfDepotOf = f => surfMap().sites.find(s => s.kind === 'depot' && surfWorld().factions[s.slot] === f);
const surfStanding = f => campaign.standing[f] ?? 0;
const surfRand = (...salt) => { const op = surfOp(); return seededRandom(hashSeed(campaign.seed, campaign.world, surfWorld().ops, op?.day ?? 0, ...salt)); };
const surfName = f => FACTIONS[f]?.name ?? f;
const surfShort = f => surfName(f).replace(/^(House|The) /, '');

function surfSay(text) { const op = surfOp(); if (op) op.log = [text, ...op.log].slice(0, 4); }

// ---- Borders ------------------------------------------------------------------------
function surfFlip(d, f, helped = false) {
  const w = surfWorld();
  w.own[d] = f;
  surfWatchDepots();
  if (helped) w.helped[d] = f; else delete w.helped[d];
  for (const id of w.factions) if (w.own.filter(o => o === id).length > w.own.length / 2 && w.holder !== id) {
    w.holder = id;
    surfSay(`${surfName(id)} now holds ${worldById(campaign.world).name}.`);
  }
  // Work posted against ground that changed hands is void.
  const op = surfOp();
  if (op) op.jobs = op.jobs.filter(c => surfOwner(c.at) === c.enemy);
}

function surfPush() {
  const w = surfWorld(), m = surfMap(), rand = surfRand('push');
  if (rand() >= SURF.push) return;
  const moves = [];
  w.own.forEach((f, d) => {
    if (w.own.filter(o => o === f).length < 2) return;
    for (const o of m.links[d]) if (w.own[o] !== f) moves.push([d, w.own[o]]);
  });
  if (!moves.length) return;
  const [d, f] = surfPick(rand, moves);
  surfSay(`${surfShort(f)} took ${m.names[d]} from ${surfShort(w.own[d])}.`);
  surfFlip(d, f);
}

function surfIncome() {
  const w = surfWorld();
  const n = Object.entries(w.helped).filter(([d, f]) => w.own[d] === f && surfStanding(f) >= SURF.patron).length;
  return Math.min(SURF.incomeCap, n * SURF.income);
}

// ---- Sight --------------------------------------------------------------------------
function surfKit() {
  let eyes = 0, drones = 0;
  for (const id of lanceIds()) {
    const type = mechType(id), base = UNIT_TYPES[type], fit = Object.values(campaignFit(id)).map(i => ITEMS[i]).filter(Boolean);
    const sensor = fit.find(i => i.role === 'sensor');
    const kinds = (sensor?.sensors ?? base.sensors ?? []).length;
    const reach = (upgradedStats(id).sight || 240) * (sensor?.sight ?? 1);
    eyes = Math.max(eyes, (reach >= 300 ? 1 : 0) + (kinds >= 4 || reach >= 400 ? 1 : 0));
    drones += fit.filter(i => i.role === 'droneBay').length;
  }
  return { eyes, drones };
}
function surfSight(at = surfOp()?.at) {
  const { eyes, drones } = surfKit();
  return 2 + eyes + (drones ? 1 : 0) + (SURF_TERRAIN[surfMap().cells[at]?.t]?.high ? 1 : 0);
}
const surfScoutRange = () => surfKit().drones ? 3 : 2;
const surfSeen = i => surfOp()?.seen[i] === '1';
function surfVisible(i) {
  const op = surfOp();
  if (!op) return true;
  return surfDist(i, op.at) <= surfSight() || surfDist(i, op.drop) <= 1 || (op.scout >= 0 && surfDist(i, op.scout) <= surfScoutRange());
}
const surfKnown = f => surfVisible(f.at);
function surfReveal(at, range) {
  const op = surfOp();
  op.seen = op.seen.split('').map((v, i) => v === '1' || surfDist(i, at) <= range ? '1' : '0').join('');
}
function surfScout(at) {
  const op = surfOp();
  if (!surfFree() || op.scout >= 0 || !surfMap().cells[at]) return false;
  op.scout = at;
  surfReveal(at, surfScoutRange());
  const n = op.forces.filter(f => surfDist(f.at, at) <= surfScoutRange()).length;
  surfSay(n ? `Drone spotted ${n} force${n > 1 ? 's' : ''}.` : 'Drone found the ground clear.');
  saveRun();
  return true;
}

// ---- Moving -------------------------------------------------------------------------
const surfFree = () => { const op = surfOp(); return !!op && !op.contact && !op.event; };
const surfDayMoves = () => surfOp().supply > 0 ? SURF.moves : SURF.dryMoves;
const surfHostile = f => !(f.truce >= surfOp().day) && (SURF_FORCES[f.kind].hunts || surfStanding(f.f) < SURF.ally);
const surfThreat = i => surfOp().forces.find(f => surfHostile(f) && surfDist(f.at, i) <= 1);
const surfFlood = from => surfSearch(surfMap(), from, surfCost).dist;

// Routes bend around forces in sight; hidden ones are met on the way.
function surfRoute(from, to) {
  const op = surfOp();
  const watch = op ? op.forces.filter(f => surfHostile(f) && surfKnown(f) && f.at !== to) : [];
  const tree = surfSearch(surfMap(), from, i => surfCost(i) + (watch.some(f => surfDist(f.at, i) <= 1) ? 6 : 0));
  const path = surfTrace(tree, to);
  return { path, cost: path.length || from === to ? path.reduce((s, i) => s + surfCost(i), 0) : Infinity };
}
const surfReach = () => {
  const op = surfOp(), tree = surfSearch(surfMap(), op.at, surfCost, op.moves);
  return new Set(tree.dist.map((d, i) => d < Infinity ? i : -1).filter(i => i >= 0));
};

// Days after today before the lance can stand on `to`, walking `path`.
function surfWalkDays(path, moves = surfOp().moves, perDay = surfDayMoves()) {
  let days = 0;
  for (const i of path) {
    const c = surfCost(i);
    if (c > moves) { days++; moves = perDay; }
    moves -= c;
  }
  return days;
}
function surfDaysTo(to) {
  const op = surfOp();
  if (to === op.at) return 0;
  const path = surfTrace(surfSearch(surfMap(), op.at, surfCost), to);
  return path.length ? surfWalkDays(path) : Infinity;
}

function surfMarch(to) {
  const op = surfOp();
  if (!surfFree() || to === op.at || !(surfCost(to) < Infinity)) return false;
  const { path } = surfRoute(op.at, to);
  op.goal = to;
  let moved = false;
  for (const i of path) {
    const c = surfCost(i);
    if (c > op.moves) break;
    const foe = surfThreat(i);
    if (foe && foe.at === i) { surfMeet(foe); break; }
    op.moves -= c; op.prev = op.at; op.at = i; moved = true;
    surfReveal(i, surfSight());
    surfArrive();
    if (foe) { surfMeet(foe); break; }
  }
  if (op.at === to) op.goal = null;
  saveRun();
  return moved || !!op.contact;
}

function surfMeet(f, ambush = false) {
  const op = surfOp();
  op.contact = f.id;
  if (ambush) f.ambush = 1; else delete f.ambush;
  surfSay(`${surfShort(f.f)} ${SURF_FORCES[f.kind].name.toLowerCase()} in contact.`);
}
const surfFoe = () => { const op = surfOp(); return op?.forces.find(f => f.id === op.contact); };

function surfWithdraw() {
  const op = surfOp(), f = surfFoe();
  if (!f) return false;
  const paid = Math.min(op.moves, SURF.withdraw);
  op.moves -= paid; op.debt += SURF.withdraw - paid;
  const safe = i => surfCost(i) < Infinity && !op.forces.some(o => o.at === i || (surfHostile(o) && surfDist(o.at, i) <= 1));
  const back = safe(op.prev) && surfDist(op.prev, op.at) === 1 ? op.prev
    : surfNear(op.at).filter(safe).sort((a, b) => surfDist(b, f.at) - surfDist(a, f.at))[0];
  if (back != null) { op.prev = op.at; op.at = back; surfReveal(back, surfSight()); surfArrive(); }
  f.hold = 1; // they let the lance go for a night
  if (back == null) f.truce = op.day + 1;
  op.contact = null; op.goal = null;
  surfSay('Withdrew from contact.');
  saveRun();
  return true;
}
const surfTollCost = f => Math.round(SURF_FORCES[f.kind].toll * (1 + surfOp().alert * 0.1) / 10) * 10;
function surfToll() {
  const op = surfOp(), f = surfFoe();
  if (!f || campaign.credits < surfTollCost(f)) return false;
  campaign.credits -= surfTollCost(f);
  f.truce = op.day + 2;
  op.contact = null;
  surfSay(`Toll paid. ${surfShort(f.f)} lets you pass for two days.`);
  saveRun();
  return true;
}

// ---- Supply -------------------------------------------------------------------------
const surfFriendly = f => surfStanding(f) >= 0;
function surfSupplies(i) {
  const op = surfOp(), s = surfSiteAt(i);
  if (i === op.drop) return true;
  if (s?.kind === 'town') return surfFriendly(surfOwner(i));
  return s?.kind === 'depot' && surfCleared(s);
}
const surfSupplyPoints = () => [surfOp().drop, ...surfMap().sites.map(s => s.at).filter(surfSupplies)];
function surfNearestSupply() {
  const d = surfFlood(surfOp().at);
  return surfSupplyPoints().sort((a, b) => d[a] - d[b])[0];
}
function surfArrive() {
  const op = surfOp();
  if (op.supply < SURF.supply && surfSupplies(op.at)) { op.supply = SURF.supply; surfSay('Resupplied.'); }
}

// ---- The operation ------------------------------------------------------------------
function surfLand(at) {
  if (mode !== 'run' || surfOp() || !surfMap().landings.includes(at)) return false;
  const w = surfWorld();
  w.ops++;
  // Depots taken on an earlier visit are garrisoned again.
  w.cleared = w.cleared.filter(id => surfMap().sites[id]?.kind !== 'depot');
  const op = surfState().op = {
    world: campaign.world, day: 1, moves: SURF.moves, debt: 0, supply: SURF.supply, alert: 0,
    at, prev: at, drop: at, host: surfOwner(at), goal: null, contact: null, event: null, scout: -1,
    seen: '0'.repeat(SURF.cols * SURF.rows), jobs: [], forces: [], used: [], log: [],
    draws: 0, next: 1, battles: 0, won: 0, earned: 0, grudge: null,
  };
  surfState().last = null;
  campaign.contract = null;
  surfWatchDepots(true);
  surfReveal(at, surfSight());
  const rand = surfRand('land');
  const others = w.factions.filter(f => f !== op.host);
  ['patrol', 'patrol', 'column'].forEach((kind, i) => surfSpawn(kind, others[i] ?? surfPick(rand, others)));
  surfPost(SURF.jobs);
  surfSay(`Landed in ${surfMap().names[surfMap().cells[at].d]}. ${SURF.days} days on the ground.`);
  saveRun();
  return true;
}

function surfEnd(forced) {
  const op = surfOp();
  let fine = 0;
  if (forced) {
    fine = Math.min(SURF.fineCap, Math.floor(campaign.credits * SURF.fine));
    campaign.credits -= fine;
    wearShip('battle'); wearShip('battle');
  }
  surfState().last = { world: op.world, days: Math.min(op.day, SURF.days), battles: op.battles, won: op.won, earned: op.earned, forced, fine };
  surfState().op = null;
  campaign.contract = null;
  refreshBoard();
  saveRun();
  return true;
}
function surfLift() {
  const op = surfOp();
  return surfFree() && op.at === op.drop ? surfEnd(false) : false;
}

const surfRaise = n => { const op = surfOp(); op.alert = clamp(op.alert + n, 0, SURF.alertMax); };

function surfMend(share, cap = 1) {
  for (const id of lanceIds()) {
    const type = mechType(id);
    if (share < 0) campaign.damage[id] ??= { parts: Object.fromEntries(Object.entries(BODIES[type].parts).map(([p, d]) =>
      [p, { share: 1, state: 'ok', armor: { front: 0, side: 0, rear: 0, top: 0, ...d.armor } }])), modules: {}, wrecked: false };
    const saved = campaign.damage[id];
    if (!saved) continue;
    for (const [p, s] of Object.entries(saved.parts)) {
      if (share > 0) {
        if (s.share < cap) s.share = Math.min(cap, s.share + share);
        if (s.share > 0) s.state = 'ok';
        const stock = BODIES[type].parts[p]?.armor ?? {};
        for (const face of Object.keys(s.armor || {})) if (stock[face]) s.armor[face] = Math.max(s.armor[face], Math.min(Math.round(stock[face] * cap), Math.round(s.armor[face] + stock[face] * share)));
      } else if (s.state === 'ok') s.share = Math.max(Math.min(s.share, 0.25), s.share + share);
    }
  }
}

const surfCanCamp = () => surfFree() && surfOp().moves >= SURF.camp && surfOp().supply > 0;
function surfCamp() {
  if (!surfCanCamp()) return false;
  surfMend(SURF.campHeal, SURF.campCap);
  surfRaise(-1);
  surfSay('Made camp. Lance patched, alert down.');
  return surfEndDay();
}

// `quiet`: a day of rest after battle, when no one comes looking.
function surfEndDay(quiet = false) {
  const op = surfOp();
  if (!op || (!quiet && !surfFree())) return false;
  if (campaign.contract?.surface) campaign.contract = null;
  op.day++;
  if (op.day > SURF.days) return surfEnd(op.at !== op.drop);
  if (!surfSupplies(op.at)) op.supply = Math.max(0, op.supply - 1);
  if (!op.supply) surfSay('Out of supply: fewer moves, no field repair.');
  op.moves = Math.max(SURF.dryMoves, surfDayMoves() - op.debt);
  op.debt = 0; op.scout = -1;
  const pay = surfIncome();
  if (pay) { campaign.credits += pay; op.earned += pay; surfSay(`Districts paid ${formatCredits(pay)}.`); }
  if (op.day % SURF.alertEvery === 1) surfRaise(1);
  surfPush();
  surfWatchDepots();
  surfHunt();
  surfMoveFoes(quiet);
  const before = op.jobs.length;
  op.jobs = op.jobs.filter(c => c.until >= op.day);
  if (op.jobs.length < before) surfSay('A contract expired.');
  if (op.battles < SURF.battles) surfPost(op.jobs.length < 2 ? 2 - op.jobs.length : 1);
  if (!quiet && !op.calm && !op.contact && op.at !== op.drop) {
    const rand = surfRand('event');
    if (rand() < SURF.event) {
      const ids = Object.keys(SURF_EVENTS).filter(id => !op.used.includes(id));
      if (ids.length) { op.event = surfPick(rand, ids); op.used.push(op.event); }
    }
  }
  saveRun();
  return true;
}

// ---- Enemy forces -------------------------------------------------------------------
function surfSpawn(kind, f, at) {
  const op = surfOp(), m = surfMap(), rand = surfRand('spawn', op.next);
  if (at == null) {
    const ok = m.cells.map((_, i) => i).filter(i => surfCost(i) <= 2 && surfDist(i, op.at) >= 4 && surfDist(i, op.drop) >= 3
      && !m.siteAt[i] && !op.forces.some(o => surfDist(o.at, i) < 2));
    const home = ok.filter(i => surfOwner(i) === f);
    const pool = home.length ? home : ok;
    if (!pool.length) return null;
    at = surfPick(rand, pool);
  }
  const lead = FACTIONS[f].kit.find(t => SURF_DOCTRINE[t]);
  const force = { id: 'f' + op.next++, kind, f, at, home: at, doc: rand() < 0.7 && lead ? SURF_DOCTRINE[lead] : surfPick(rand, Object.keys(DOCTRINES)) };
  op.forces.push(force);
  return force;
}

function surfHunt() {
  const op = surfOp();
  if (op.calm) return;
  const w = surfWorld(), rand = surfRand('hunt');
  const hunters = op.forces.filter(f => f.kind === 'hunter').length;
  if (op.alert >= 2 && hunters < Math.floor(op.alert / 2) && (rand() < 0.5 || op.alert >= 4)) {
    const f = op.grudge ?? w.factions.find(id => id !== op.host);
    if (surfSpawn('hunter', f)) surfSay(`${surfShort(f)} hunters are on your trail.`);
  }
  const roaming = op.forces.filter(f => f.kind !== 'hunter').length;
  if (roaming < 2 && rand() < 0.35) surfSpawn('patrol', surfPick(rand, w.factions.filter(id => id !== op.host)));
}

function surfMoveFoes(quiet) {
  const op = surfOp(), rand = surfRand('move');
  const toward = surfFlood(op.at);
  for (const f of op.forces) {
    if (f.hold) { delete f.hold; continue; }
    const spec = SURF_FORCES[f.kind];
    const chase = !quiet && surfHostile(f) && op.at !== op.drop && (spec.hunts || surfDist(f.at, op.at) <= 2 + (op.alert >= 3 ? 1 : 0));
    for (let s = 0; s < spec.steps; s++) {
      if (surfDist(f.at, op.at) <= 1) break;
      const steps = surfNear(f.at).filter(i => surfCost(i) < Infinity && surfDist(i, op.drop) > 1 && i !== op.at
        && !op.forces.some(o => o.at === i) && !(quiet && surfDist(i, op.at) <= 1));
      if (!steps.length) break;
      if (chase) {
        const best = steps.sort((a, b) => toward[a] - toward[b])[0];
        if (toward[best] >= toward[f.at]) break;
        f.at = best;
      } else {
        if (rand() < 0.3) break;
        const roam = steps.filter(i => surfDist(i, f.home) <= 3 && surfDist(i, op.at) > 1);
        if (roam.length) f.at = surfPick(rand, roam);
      }
    }
    if (!quiet && !op.contact && op.at !== op.drop && surfHostile(f) && surfDist(f.at, op.at) <= 1) surfMeet(f, true);
  }
}

const surfDepotLost = f => { const d = surfDepotOf(f); return !!d && (surfCleared(d) || surfOwner(d.at) !== f); };

// Starts the clock on a faction that lost its depot. op.regroup[f]: the day supply is back.
// `settled`: losses from before this landing are long made good.
function surfWatchDepots(settled = false) {
  const op = surfOp();
  if (!op) return;
  for (const f of surfWorld().factions) {
    if (!surfDepotLost(f)) { if (op.regroup) delete op.regroup[f]; continue; }
    op.regroup ??= {};
    op.regroup[f] ??= settled ? op.day : op.day + (surfCleared(surfDepotOf(f)) ? SURF.seize : SURF.regroup);
  }
}

function surfBlock(f, from) {
  const m = surfMap(), w = surfWorld(), held = new Set([from]), queue = [from];
  for (let j = 0; j < queue.length; j++) for (const o of m.links[queue[j]]) if (!held.has(o) && w.own[o] === f) { held.add(o); queue.push(o); }
  return held;
}

// A force is cut off when no chain of its own districts leads to supply: the depot, or,
// some days after that falls, the largest block of ground the faction still holds.
// A force roaming foreign ground stays supplied while that ground borders the chain.
function surfCutOff(f, at) {
  const depot = surfDepotOf(f), m = surfMap(), w = surfWorld();
  if (!depot) return false;
  const here = m.cells[at].d;
  let fed = new Set();
  if (!surfDepotLost(f)) fed = surfBlock(f, m.cells[depot.at].d);
  else {
    const op = surfOp(), back = op?.regroup?.[f];
    if (op && !(back <= op.day)) return true;
    w.own.forEach((o, d) => { if (o === f && !fed.has(d)) { const b = surfBlock(f, d); if (b.size > fed.size) fed = b; } });
  }
  if (w.own[here] !== f) return !m.links[here].some(d => fed.has(d));
  return !fed.has(here);
}

// ---- Contracts ----------------------------------------------------------------------
// One draw of the ordinary board, on a hop of its own so each draw differs.
function surfDeal() {
  const op = surfOp(), n = op.draws++;
  if (!n && campaign.board?.length && campaign.board.every(c => c.world === campaign.world && c.mission?.risk)) return campaign.board;
  const { hop, board } = campaign;
  campaign.hop = 1000 + hop * 50 + surfWorld().ops * 20 + n;
  try { return refreshBoard(); } finally { campaign.hop = hop; campaign.board = board; }
}

function surfPost(count) {
  const op = surfOp(), m = surfMap(), w = surfWorld();
  count = Math.min(count, SURF.jobs - op.jobs.length);
  if (count <= 0) return;
  const rand = surfRand('post', op.draws);
  const tree = surfSearch(m, op.at, surfCost);
  const employers = w.factions.filter(hireable);
  if (!employers.length) return;
  const days = i => surfWalkDays(surfTrace(tree, i));
  const board = [...surfDeal()];
  while (count-- > 0 && board.length) {
    const job = board.splice(Math.floor(rand() * board.length), 1)[0];
    const employer = employers.includes(job.employer) ? job.employer : surfPick(rand, employers);
    const open = m.cells.map((_, i) => i).filter(i => tree.dist[i] < Infinity && i !== op.at && surfDist(i, op.drop) > 1 && !m.siteAt[i]
      && m.cells[i].t !== 'ford' && !surfNear(i).some(o => m.siteAt[o]) && surfOwner(i) !== employer && !op.jobs.some(c => surfDist(c.at, i) < 3)
      && !op.forces.some(f => f.at === i) && op.day + days(i) <= SURF.days);
    const band = open.filter(i => tree.dist[i] >= SURF.near && tree.dist[i] <= SURF.far);
    const close = open.filter(i => tree.dist[i] <= SURF.far);
    let pool = band.length ? band : close.length ? close : open;
    if (!pool.length) continue;
    const aimed = pool.filter(i => surfOwner(i) === job.enemy);
    if (aimed.length) pool = aimed;
    const at = surfPick(rand, pool), enemy = surfOwner(at);
    const fresh = jobsFor(employer).filter(t => !op.jobs.some(c => c.template === t));
    const template = fresh.includes(job.template) || !fresh.length ? job.template : surfPick(rand, fresh);
    const c = { id: 'j' + op.next++, at, employer, enemy, template, risk: job.mission.risk || 'mid', seed: job.seed,
      posted: op.day, until: Math.min(SURF.days, op.day + days(at) + SURF.slack) };
    if (job.chain && employer === job.employer && enemy === job.enemy) c.chain = job.chain;
    const mission = surfMission(c);
    Object.assign(c, { name: mission.name, pay: mission.reward, mods: mission.mods || [], foes: surfFoeCount(mission) });
    op.jobs.push(c);
  }
}

const surfFoeCount = mission => mission.spawns.filter(s => threatOf(s[0]) || s[0] === 'bunker').length;

function surfMission(c, site) {
  const standing = surfStanding(c.employer);
  const mission = generateMission({ seed: c.seed, world: campaign.world, employer: c.employer, enemy: c.enemy, template: c.template,
    risk: c.risk, chain: c.chain, depth: campaign.contractsWon, standing, ...(c.mods && { mods: c.mods }), ...(site && { site }) });
  mission.reward = c.pay ?? payFor(mission.reward, standing);
  return mission;
}

// ---- From hex to battle -------------------------------------------------------------
const SURF_COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const surfCompass = a => SURF_COMPASS[(Math.round(a / (Math.PI / 4)) + 8) % 8];

// What stands at a fight, whoever called it: { at, enemy, kind, ... }.
function surfTarget(t) {
  if (t.kind && SURF_FORCES[t.kind]) return { at: t.at, enemy: t.f, force: t };
  if (t.employer) return { at: t.at, enemy: t.enemy, job: t };
  return { at: t.at, enemy: surfOwner(t.at), site: t };
}

function surfField(t) {
  const op = surfOp(), m = surfMap(), { at, enemy, force, job, site } = surfTarget(t);
  const from = op.at !== at ? op.at : op.prev !== at ? op.prev : (surfNear(at)[0]);
  const [x0, y0] = surfXY(from), [x1, y1] = surfXY(at);
  const ground = SURF_TERRAIN[m.cells[at].t], guard = site && SURF_SITES[site.kind].guard;
  const wet = surfNear(at).some(i => m.cells[i].t === 'water');
  const lead = FACTIONS[enemy].kit.find(k => SURF_DOCTRINE[k]);
  const field = {
    biome: ground.biome ?? m.biome,
    layouts: guard ? [...guard.layouts] : [...(wet && ground === SURF_TERRAIN.plains ? ['coastline'] : []), ...ground.layouts],
    avoid: campaign.lastJob?.layout ? [campaign.lastJob.layout] : [],
    approach: Math.atan2(y0 - y1, x0 - x1),
    doctrine: force?.doc ?? (lead && hashSeed(job?.seed ?? at, 'doc') % 3 ? SURF_DOCTRINE[lead] : surfPick(seededRandom(hashSeed(job?.seed ?? at, enemy, 'doctrine')), Object.keys(DOCTRINES))),
    force: Math.round(clamp((force ? SURF_FORCES[force.kind].force : guard?.force ?? 1) + (op.alert - 2) * 0.05, 0.7, 1.3) * 100) / 100,
    notes: [[m.names[m.cells[at].d], `Day ${op.day}. ${ground.name}, approach from the ${surfCompass(Math.atan2(y0 - y1, x0 - x1))}`]],
  };
  // A shape is only a hint, and only one the job can take.
  const shape = force?.ambush ? 'ambush' : guard?.shape ?? ground.shape;
  const suits = CONTRACT_JOBS[job?.template ?? guard?.template ?? surfSkirmish(t).template]?.shapes;
  if (shape && (!suits || suits.includes(shape))) field.shape = shape;
  if (surfCutOff(enemy, at)) { field.wear = SURF.wear; field.notes.push(['Cut off', 'Enemy supply is cut. Hulls start at 80%']); }
  if (surfBackup(t)) { field.reserve = true; field.notes.push(['Second force', 'Another enemy force is close. ' + formatTime(RESERVE_AT.field)]); }
  if (SURF_TERRAIN[m.cells[from].t].high) { field.intel = true; field.notes.push(['High ground', 'You looked down on the field. Map charted']); }
  return field;
}
function surfBackup(t) {
  const { at, force } = surfTarget(t);
  return surfOp().forces.find(f => f !== force && surfHostile(f) && surfDist(f.at, at) <= SURF.reserve);
}

// Who quietly backs a fight nobody hired you for.
const surfBacker = enemy => surfWorld().factions.filter(f => f !== enemy).sort((a, b) => surfStanding(b) - surfStanding(a))[0];

function surfSkirmish(t) {
  const { at, enemy, force, site } = surfTarget(t);
  const spec = force ? SURF_FORCES[force.kind] : SURF_SITES[site.kind].guard;
  const seed = hashSeed(campaign.seed, campaign.world, surfWorld().ops, force?.id ?? 's' + site.id);
  return { id: force?.id ?? 's' + site.id, at, employer: surfBacker(enemy), enemy, seed, risk: spec.risk, mods: [],
    template: spec.template ?? spec.jobs[seed % spec.jobs.length], ...(surfOp().alert >= 4 && force?.kind === 'hunter' && { risk: 'high' }) };
}
function surfBattle(t) {
  const c = t.employer ? t : surfSkirmish(t);
  const site = surfField(t), mission = surfMission(c, site);
  mission.sized = { worth: lanceStamp(), depth: campaign.contractsWon, site, ...(!t.employer && { sides: 0.5 }) };
  if (!t.employer) {
    mission.reward = Math.round(mission.reward * SURF.skirmishPay / 10) * 10;
    for (const o of mission.objectives) if (o.reward) o.reward = Math.round(o.reward * 0.5);
    const what = t.kind && SURF_FORCES[t.kind] ? `${surfShort(c.enemy)} ${SURF_FORCES[t.kind].name.toLowerCase()}` : `${t.name} ${SURF_SITES[t.kind].name.toLowerCase()}`;
    mission.name = proseCap(what);
  }
  return { c, mission };
}

function surfEngage(id) {
  const op = surfOp();
  if (!op || op.event) return false;
  const job = op.jobs.find(c => c.id === id), force = op.forces.find(f => f.id === id);
  if (job ? (job.at !== op.at || op.contact || !hireable(job.employer)) : (!force || op.contact !== id)) return false;
  return surfStart(job ?? force);
}
function surfStart(t) {
  const op = surfOp(), { c, mission } = surfBattle(t);
  const kind = t.employer ? 'job' : SURF_FORCES[t.kind] ? 'skirmish' : 'guard';
  campaign.contract = { id: `surf-${c.id}`, employer: c.employer, enemy: c.enemy, template: c.template, world: campaign.world, seed: c.seed, mission,
    ...(c.chain && { chain: c.chain }), surface: { kind, ref: t.id, at: t.at, day: op.day } };
  campaign.mission = campaign.contractsWon;
  saveRun();
  return true;
}

// Called by settleRunLance in place of fieldRepairAll.
function surfFieldRepair() {
  const op = surfOp();
  if (!op || !campaign.contract?.surface || op.supply > 0) return fieldRepairAll();
  for (const id of lanceIds()) {
    const torso = campaign.damage?.[id]?.parts?.torso;
    if (torso && torso.share < SURF.dryFloor) { torso.share = SURF.dryFloor; torso.state = 'ok'; }
  }
}

// Called by finishContractWin. True when the fight was no contract and is settled here.
function surfWon(job) {
  const op = surfOp(), tag = job.surface;
  if (!op || !tag) return false;
  const m = surfMap();
  op.battles++; op.won++; op.earned += job.mission.reward;
  op.contact = null; op.grudge = job.enemy;
  surfRaise(1);
  op.supply = Math.max(0, op.supply - SURF.battleSupply);
  if (tag.kind === 'job') {
    op.jobs = op.jobs.filter(c => c.id !== tag.ref);
    const d = m.cells[tag.at].d;
    surfSay(`${surfShort(job.employer)} takes ${m.names[d]}.`);
    surfFlip(d, job.employer, true);
    surfRest();
    return false;
  }
  shiftStanding(job.enemy, -SURF.skirmishStanding);
  if (tag.kind === 'skirmish') {
    op.forces = op.forces.filter(f => f.id !== tag.ref);
    surfSay(`Broke the ${surfShort(job.enemy)} force.`);
  } else {
    const s = m.sites[tag.ref];
    surfClear(s);
    if (s.kind === 'depot' && op.regroup) delete op.regroup[surfWorld().factions[s.slot]];
    surfWatchDepots();
    if (s.kind === 'ruins') surfSay(`Recovered ${ITEMS[surfGrantRare(surfRand('ruins', s.id))].name}.`);
    else { surfSay(`${s.name} depot taken. ${surfShort(surfWorld().factions[s.slot])} is cut off for ${SURF.seize} days.`); surfArrive(); }
  }
  campaign.contract = null;
  surfRest();
  saveRun();
  return true;
}

function surfRest() {
  const op = surfOp();
  op.goal = null;
  const home = surfTrace(surfSearch(surfMap(), op.at, surfCost), op.drop), news = op.log[0];
  for (let i = 0; i <= SURF.rest; i++) {
    // Rest never spends the days the walk home needs.
    const perDay = op.supply > 1 || surfSupplies(op.at) ? SURF.moves : SURF.dryMoves;
    if (op.day + 1 + surfWalkDays(home, perDay, perDay) > SURF.days) break;
    surfEndDay(true);
  }
  // The outcome of the fight stays on top.
  if (news && op.log[0] !== news) { op.log = op.log.filter(l => l !== news); surfSay(news); }
}

// Called by endMission on a loss the run survives. True when it was a surface fight.
function surfLost() {
  const op = surfOp(), tag = campaign.contract?.surface;
  if (!op || !tag) return false;
  op.battles++;
  op.jobs = op.jobs.filter(c => c.id !== tag.ref);
  op.at = op.prev = op.drop; op.contact = null; op.goal = null;
  campaign.contract = null;
  surfSay('Lance lost. Survivors regroup at the dropship.');
  surfArrive();
  if (op.day < SURF.days) surfEndDay(true);
  saveRun();
  return true;
}

// ---- Sites --------------------------------------------------------------------------
const surfScrap = n => { addScrap(n); return `${n} scrap`; };
const surfRare = () => Object.keys(ITEMS).filter(id => ITEMS[id].rare);
const surfParts = () => Object.keys(ITEMS).filter(id => ITEMS[id].shop && ITEMS[id].price > 0 && !ITEMS[id].rare);
const surfStore = (id, condition = 1) => { addStore(id, condition); return id; };
const surfGrantRare = rand => surfStore(surfPick(rand, surfRare()), 1);

const surfRepairCost = () => Math.ceil(lanceIds().reduce((s, id) => s + repairCost(id), 0) * SURF.repair);
// Full repair when the purse allows, else a patch priced by what it mends.
function surfRepairOffer() {
  const full = surfRepairCost();
  if (!full || canPayRepair(full)) return { cost: full, full: true };
  const keep = campaign.damage;
  campaign.damage = JSON.parse(JSON.stringify(keep));
  surfMend(SURF.patch);
  const cost = full - surfRepairCost();
  campaign.damage = keep;
  return cost > 0 ? { cost, full: false } : { cost: full, full: true };
}
function surfOffers(s) {
  const op = surfOp(), rand = seededRandom(hashSeed(campaign.seed, campaign.world, surfWorld().ops, 'town', s.id));
  const item = surfPick(rand, surfParts());
  const crew = makeCrew({ seed: campaign.seed, i: s.id, origin: surfOwner(s.at), salt: 'town' + surfWorld().ops });
  crew.id = `t${campaign.world}${surfWorld().ops}-${s.id}`;
  return { item: op.used.includes('i' + s.id) ? null : item, price: Math.round(ITEMS[item].price * SURF.trade),
    crew: op.used.includes('c' + s.id) ? null : crew };
}

// Each act: `can(site)` and `run(site)`.
const SURF_ACTS = {
  repair: { at: 'town', can: () => { const o = surfRepairOffer(); return o.cost > 0 && canPayRepair(o.cost); }, run: () => {
    const o = surfRepairOffer();
    payRepair(o.cost);
    if (o.full) for (const id of lanceIds()) delete campaign.damage[id]; else surfMend(SURF.patch);
    surfSay(o.full ? 'Town fitters repaired the lance.' : 'Town fitters patched the lance.');
  } },
  buy: { at: 'town', can: s => { const o = surfOffers(s); return !!o.item && campaign.credits >= o.price; }, run: s => {
    const o = surfOffers(s);
    campaign.credits -= o.price; surfStore(o.item); surfOp().used.push('i' + s.id);
    surfSay(`Bought ${ITEMS[o.item].name}.`);
  } },
  hire: { at: 'town', can: s => { const o = surfOffers(s); return !!o.crew && campaign.credits >= o.crew.hire && campaign.crew.length < crewCap(); }, run: s => {
    const { crew } = surfOffers(s);
    campaign.credits -= crew.hire; campaign.crew.push(crew); surfOp().used.push('c' + s.id);
    surfSay(`${crew.name} signed on.`);
  } },
  scrap: { at: 'wreck', can: () => true, run: s => { surfClear(s); surfSay(`Stripped the wreck for ${surfScrap(SURF.scrap)}.`); } },
  salvage: { at: 'wreck', can: () => true, run: s => {
    surfClear(s);
    surfSay(`Pulled ${ITEMS[surfStore(surfPick(surfRand('wreck', s.id), surfParts()), 0.8)].name} from the wreck.`);
  } },
  guard: { at: ['ruins', 'depot'], can: () => true, run: s => surfStart(s) },
  dig: { at: 'ruins', can: () => true, run: s => {
    surfClear(s);
    const rand = surfRand('dig', s.id);
    if (rand() < SURF.dig) surfSay(`Dug out ${ITEMS[surfGrantRare(rand)].name}.`);
    else { surfMend(-0.15); surfRaise(1); surfSay('The dig tripped a charge. Lance hurt, alert up.'); }
  } },
};
function surfCan(act, s = surfSiteAt(surfOp()?.at)) {
  const a = SURF_ACTS[act];
  if (!a || !s || !surfFree() || s.at !== surfOp().at || ![].concat(a.at).includes(s.kind)) return false;
  if (s.kind === 'town' ? !surfFriendly(surfOwner(s.at)) : surfCleared(s)) return false;
  return a.can(s);
}
function surfAct(act) {
  if (!surfCan(act)) return false;
  SURF_ACTS[act].run(surfSiteAt(surfOp().at));
  saveRun();
  return true;
}

// ---- Events -------------------------------------------------------------------------
const surfAfford = ch => !((ch.fx.credits ?? 0) < 0) || campaign.credits >= -ch.fx.credits;
function surfApply(fx, rand) {
  const op = surfOp();
  if (fx.credits) campaign.credits = Math.max(0, campaign.credits + fx.credits);
  if (fx.supply) op.supply = clamp(op.supply + fx.supply, 0, SURF.supply);
  if (fx.alert) surfRaise(fx.alert);
  if (fx.moves) op.moves = Math.max(0, op.moves + fx.moves);
  if (fx.heal) surfMend(fx.heal);
  if (fx.standing) shiftStanding(surfOwner(op.at), fx.standing);
  if (fx.reveal) surfReveal(op.at, fx.reveal);
  if (fx.scrap) surfScrap(fx.scrap);
  if (fx.part) surfStore(surfPick(rand, surfParts()), 0.9);
}
function surfChoose(i) {
  const op = surfOp(), e = SURF_EVENTS[op?.event], ch = e?.choices[i];
  if (!ch || !surfAfford(ch)) return false;
  const rand = surfRand('choose', op.event), hit = ch.odds == null || rand() < ch.odds;
  surfApply(hit ? ch.fx : ch.miss, rand);
  surfSay(hit ? ch.done : ch.missed);
  op.event = null;
  saveRun();
  return true;
}
