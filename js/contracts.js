// Contract missions: same shape as a MISSIONS row, built from seed + job + enemy kit.
// Jobs, layouts, biomes, doctrines, modifiers and side objectives are tables;
// generateMission fills one row. Battle events and spawn orders: director.js.

// ---- Tables ------------------------------------------------------------------

// Ground of each world: thresholds for generateMap, and the layouts it favours.
const BIOMES = {
  dust:    { name: 'Dust flats', rock: 0.7, water: 0.22, scrub: 0.72, layouts: ['flats', 'pincer'] },
  crags:   { name: 'Crags', rock: 0.6, water: 0.26, scrub: 0.7, layouts: ['canyon', 'pass'] },
  marsh:   { name: 'Marsh', rock: 0.72, water: 0.4, scrub: 0.6, layouts: ['isles', 'crossing'] },
  woods:   { name: 'Overgrowth', rock: 0.69, water: 0.3, scrub: 0.5, layouts: ['thicket', 'crossing'] },
  foundry: { name: 'Slag fields', rock: 0.64, water: 0.28, scrub: 0.8, layouts: ['basin', 'pass'] },
  coast:   { name: 'Coast', rock: 0.66, water: 0.37, scrub: 0.66, layouts: ['isles', 'crossing'] },
};
const WORLD_BIOMES = {
  nightwell: 'woods', anvilreach: 'foundry', tidemark: 'coast', duskcut: 'crags', chartgate: 'marsh',
  ironvale: 'crags', magazine: 'foundry', ledgerbay: 'coast', wallhaven: 'foundry', pearlroad: 'dust',
  ashcrown: 'crags', splitkeep: 'crags', ashfall: 'dust', redwake: 'marsh', hallow: 'woods',
  range: 'dust', lattice: 'woods', ritefall: 'foundry',
};

// Each layout shapes the ground between drop and target. `f(t, side)` is a tile `t` of the
// way along that axis and `side` tiles off it; `cut` paints a stroke; `via` routes the road.
const LAYOUTS = {
  pass: { name: 'Mountain pass', text: 'One gap through a ridge, and a long way round', build: ({ f, cut, via, flip }) => {
    cut('ROCK', f(0.5, -40), f(0.5, 40), 3);
    cut('GROUND', f(0.42, 0), f(0.58, 0), 3);
    via([f(0.5, 0)]); via([f(0.5, 13 * flip)]);
  } },
  crossing: { name: 'River crossing', text: 'A river splits the field; two fords', build: ({ f, cut, via }) => {
    cut('WATER', f(0.5, -40), f(0.5, 40), 2.6);
    via([f(0.5, -6)]); via([f(0.5, 7)]);
  } },
  canyon: { name: 'Canyon', text: 'Rock walls either side of the approach', build: ({ f, cut, via, flip }) => {
    cut('ROCK', f(0.25, 7), f(0.75, 7), 2.6); cut('ROCK', f(0.25, -7), f(0.75, -7), 2.6);
    via([f(0.35, 2 * flip), f(0.65, -2 * flip)]);
  } },
  pincer: { name: 'Split approach', text: 'Two roads around high ground', build: ({ f, cut, via }) => {
    cut('ROCK', f(0.42, 0), f(0.58, 0), 4.5);
    via([f(0.5, 10)]); via([f(0.5, -10)]);
  } },
  basin: { name: 'Walled basin', text: 'The target sits inside a broken ring of rock', build: ({ ring, cut, via, f, flip }) => {
    for (const [a, b] of [[0.7, 1.9], [2.6, 3.7], [4.4, 5.6]]) cut('ROCK', ring(a, 10), ring(b, 10), 2.2);
    via([f(0.5, 4 * flip)]);
  } },
  flats: { name: 'Open flats', text: 'Long sight lines, little cover', build: ({ f, cut, via, flip }) => {
    cut('GROUND', f(0.2, 0), f(0.8, 0), 8);
    cut('ROCK', f(0.45, 6 * flip), f(0.5, 7 * flip), 2);
    via([f(0.5, -3 * flip)]);
  } },
  isles: { name: 'Causeways', text: 'Flooded ground crossed by causeways', build: ({ f, cut, via }) => {
    cut('WATER', f(0.4, -9), f(0.6, 9), 6); cut('WATER', f(0.55, -12), f(0.55, -12), 5);
    via([f(0.35, 5), f(0.65, -3)]); via([f(0.5, -9)]);
  } },
  thicket: { name: 'Thicket', text: 'Dense growth slows anyone off the road', build: ({ f, cut, via, flip }) => {
    cut('SCRUB', f(0.3, -6), f(0.7, 6), 7);
    via([f(0.5, 6 * flip)]);
  } },
};

const CONTRACT_RISKS = {
  low:  { name: 'Routine', force: 0.8, pay: 1, mods: 0.25 },
  mid:  { name: 'Standard', force: 1, pay: 1.2, mods: 0.7 },
  high: { name: 'Hazardous', force: 1.3, pay: 1.6, mods: 1.5 },
};

// What each unit costs out of a contract's threat budget.
const THREAT = { raider: 1, tank: 1.6, viper: 1.5, hawk: 1.5, jammer: 1.3, brute: 2.8, turret: 1.6, nest: 2 };
const KIT_THREAT = { Scout: 1.8, Sniper: 2, Artillery: 1.8, Assault: 2.8 };
const threatOf = type => THREAT[type] ?? (String(type).startsWith('kit') ? KIT_THREAT[UNIT_TYPES[type].role] ?? 2 : 0);
const LANCE_BUDGET = [0, 1.2, 2.2, 5, 8];

// How a force is made up: weight per role.
const DOCTRINES = {
  line:     { name: 'Line company', text: 'A mixed force', w: { light: 2, heavy: 2, support: 1, ranged: 1 } },
  swarm:    { name: 'Skirmishers', text: 'Many light, fast units', w: { light: 6, heavy: 0.5, support: 0.5, ranged: 1 } },
  hammer:   { name: 'Heavy column', text: 'Few, heavy units', w: { light: 0.7, heavy: 6, support: 0.5, ranged: 0.5 } },
  standoff: { name: 'Fire support', text: 'Long guns behind a thin screen', w: { light: 1.5, heavy: 0.7, support: 4, ranged: 4 } },
};
const roleOf = type => {
  const s = UNIT_TYPES[type];
  if (s.kind === 'vehicle') return type === 'tank' ? 'heavy' : 'support';
  if (s.role === 'Sniper' || s.role === 'Artillery') return 'ranged';
  return s.maxHp >= 250 ? 'heavy' : 'light';
};

// Three kit mechs of its own for every faction, fielded against lances of three or more.
const FACTION_ROSTERS = Object.fromEntries(Object.keys(FACTIONS).map((id, i) => {
  const kits = Object.keys(UNIT_TYPES).filter(t => t.startsWith('kit'));
  const of = role => kits.filter(t => UNIT_TYPES[t].role === role);
  return [id, ['Scout', 'Assault', i % 2 ? 'Artillery' : 'Sniper'].map((role, k) => of(role)[(i * 7 + k * 3) % of(role).length])];
}));

const ELITE_FITS = [
  { sensor: 'sensorSuite' }, { reactor: 'reactorHeavy' }, { sink: 'sinkDeep' }, { act: 'actuatorFast' },
];
function eliteFit(type, pick) {
  const fit = {};
  for (const [mount, m] of Object.entries(BODIES[type]?.mounts ?? {})) {
    const item = pick[mount] ?? (m.accepts === 'actuator' ? pick.act : null);
    if (item) fit[mount] = item;
  }
  return fit;
}

const DROP_ZONES = [
  { start: [[5, 42], [7, 43], [4, 40], [8, 41]], at: [6, 42] },
  { start: [[5, 5], [7, 6], [4, 8], [8, 4]], at: [6, 6] },
  { start: [[58, 42], [56, 43], [59, 40], [55, 41]], at: [57, 42] },
  { start: [[58, 5], [56, 4], [59, 7], [55, 6]], at: [57, 6] },
  { start: [[31, 44], [33, 44], [30, 42], [34, 42]], at: [32, 44] },
  { start: [[31, 3], [33, 3], [30, 5], [34, 5]], at: [32, 4] },
  { start: [[4, 22], [6, 24], [5, 20], [7, 26]], at: [5, 23] },
  { start: [[59, 22], [57, 24], [60, 20], [56, 26]], at: [58, 23] },
];

// ---- Jobs ----------------------------------------------------------------------
// far: least distance from the drop. force: share of the budget (small: for two mechs or fewer). guns: turrets at the target.
// next: the follow-up a win can open.
const CONTRACT_JOBS = {
  assault: { layouts: ['pincer', 'basin', 'crossing'], far: 24, force: 1, small: 0.6, guns: true, next: 'holdout', build: c => {
    c.add('bunker', c.main, 'bunker');
    c.barrels(c.main);
    if (c.heat >= 3 && c.variant < 0.5) {
      const post = c.site(c.f(0.55, 0), 4);
      c.squad(post, c.budget * 0.4, 'picket', { mark: 'Picket' });
      c.goal({ id: 'picket', type: 'destroy', tag: 'picket', text: 'Break the forward picket', intel: [post] });
      c.goal({ after: ['picket'], type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker', intel: [c.main] });
    } else c.goal({ type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker', intel: [c.main] });
    c.squad(c.main, c.budget);
  } },
  relays: { layouts: ['thicket', 'isles', 'flats'], far: 22, force: 1.1, small: 0.9, guns: true, next: 'assault', build: c => {
    const sites = c.spread(3, 16);
    sites.forEach((s, i) => { c.add('relay', s, 'relay'); c.squad(s, c.full / 3, null, null, i < 2 ? 1 : 0); });
    c.goal({ type: 'destroy', tag: 'relay', text: 'Destroy the relay towers', intel: sites });
    c.objectives.push({ type: 'reach', at: c.sideSite(), reward: 500, text: 'Recover the supply cache' });
  } },
  cache: { open: true, layouts: ['basin', 'crossing', 'thicket'], far: 22, force: 1, guns: true, next: 'extract', build: c => {
    c.squad(c.main, c.budget);
    c.barrels(c.main, 3);
    c.goal({ type: 'reach', at: c.main, text: 'Recover the supply cache' });
  } },
  gate: { layouts: ['pass', 'canyon', 'pass'], far: 28, force: 1, small: 0.6, guns: true, next: 'bounty', build: c => {
    const post = c.site(c.f(0.5, 0), 4);
    c.squad(post, c.budget * 0.5, 'gate', { mark: 'Gate guard' });
    c.add('bunker', c.main, 'bunker');
    c.barrels(c.main);
    c.squad(c.main, c.budget, null, null, c.lance <= 2 ? 0 : 1);
    c.goal({ id: 'gate', type: 'destroy', tag: 'gate', text: 'Break the gate guard', intel: [post] });
    c.goal({ after: ['gate'], type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker', intel: [c.main] });
  } },
  raid: { layouts: ['flats', 'pincer', 'isles'], far: 22, force: 0.9, guns: true, next: 'hunt', build: c => {
    const sites = c.spread(c.lance <= 2 ? 2 : 3, 16);
    for (const s of sites) { c.add('depot', s, 'depot'); c.barrels(s, 3); c.squad(s, c.budget / sites.length); }
    c.goal({ type: 'destroy', tag: 'depot', text: 'Destroy the fuel depots', intel: sites });
  } },
  hunt: { layouts: ['flats', 'crossing', 'thicket'], far: 22, force: 1, next: 'bounty', build: c => {
    const sites = c.spread(c.lance <= 2 ? 2 : 3, 18);
    sites.forEach((s, i) => {
      const route = [s, sites[(i + 1) % sites.length]];
      const share = c.full / sites.length;
      const lead = c.add(c.pickUnit(share), c.near(s, 2), 'hunt', null, { route, mark: 'Quarry' });
      if (c.lance >= 3) c.squad(s, share - threatOf(lead[0]), null, { route }, 0);
    });
    c.goal({ type: 'destroy', tag: 'hunt', text: 'Destroy the marked patrol', intel: sites });
  } },
  extract: { open: true, layouts: ['canyon', 'crossing', 'thicket'], far: 24, force: 1, next: 'holdout', build: c => {
    c.squad(c.main, c.budget * 0.55);
    const lift = c.site(c.away(c.main, 18, 8), 4);
    c.keepClear(lift);
    c.goal({ id: 'cargo', type: 'reach', at: c.main, text: 'Recover the stranded cargo' });
    c.goal({ after: ['cargo'], type: 'reach', at: lift, text: 'Carry it to the lift point' });
    c.wave({ after: 'cargo', delay: 4 }, c.main, Math.max(1, c.budget), 'Alarm raised: a response force is inbound');
  } },
  holdout: { open: true, layouts: ['basin', 'flats', 'isles'], far: 18, force: 1.1, next: 'sweep', build: c => {
    c.squad(c.main, c.budget * 0.35);
    const seconds = 30 + Math.min(20, c.heat * 3) + (c.lance >= 3 ? 10 : 0);
    c.goal({ id: 'uplink', type: 'secure', at: c.main, seconds, text: `Hold the uplink for ${seconds}s` });
    const share = Math.max(1, c.budget / 2);
    c.wave({ held: 'uplink', share: 0.1 }, c.main, share, 'Uplink live: hostiles inbound');
    c.wave({ held: 'uplink', share: 0.55 }, c.main, share, 'Second wave closing on the uplink');
    c.events.push({ when: { held: 'uplink', share: 0.5 }, crates: [c.near(c.main, 2)], note: 'Supplies dropped at the uplink' });
  } },
  recon: { open: true, layouts: ['thicket', 'isles', 'canyon'], far: 20, force: 0.9, next: 'raid', build: c => {
    const points = c.spread(c.lance <= 2 ? 3 : 4, 14);
    points.forEach((p, i) => c.squad(p, c.budget / points.length, null, i % 2 ? { route: [p, points[i - 1]] } : null, i < 2 ? 1 : 0));
    c.goal({ type: 'survey', points, text: 'Survey the marked sites' });
  } },
  bounty: { layouts: ['pincer', 'basin', 'canyon'], far: 24, force: 1, next: 'sweep', build: c => {
    const type = c.strongest();
    const hull = c.lance <= 2 ? 1.6 : 1.5;
    c.budget -= threatOf(type) * hull;
    const back = c.site(c.f(0.85, 8 * c.flip), 3);
    c.add(type, c.main, 'boss', c.heat >= 2 && BODIES[type] ? eliteFit(type, c.any(ELITE_FITS)) : null,
      { hull, mark: 'Commander', ...(c.variant < 0.5 && { route: [c.main, back] }) });
    c.squad(c.main, c.budget);
    c.goal({ type: 'destroy', tag: 'boss', text: `Destroy the enemy commander (${unitName(type)})`, intel: [c.main] });
  } },
  sweep: { layouts: ['flats', 'crossing', 'pincer'], far: 22, force: 1.2, next: 'gate', build: c => {
    const sites = c.spread(3, 18);
    for (const s of sites) c.squad(s, c.full / sites.length);
    c.goal({ type: 'cull', need: 1, text: '', intel: sites });
  } },
  gambit: { layouts: ['pincer', 'crossing', 'flats'], far: 22, force: 1, next: 'relays', build: c => {
    const other = c.site(c.away(c.main, 16, 18), 5);
    c.keepClear(other);
    const hard = c.lance >= 3 ? 'bunker' : 'relay';
    c.add(hard, c.main, 'prize');
    c.squad(c.main, c.budget * 0.6);
    c.squad(other, c.budget * 0.4);
    c.goal({ group: 'gambit', type: 'destroy', tag: 'prize', text: hard === 'bunker' ? 'Destroy the command bunker' : 'Destroy the command relay', intel: [c.main] });
    c.goal({ group: 'gambit', id: 'tap', type: 'secure', at: other, seconds: 25, text: 'Hold the data tap for 25s' });
    c.wave({ held: 'tap', share: 0.2 }, other, Math.max(1, c.full * 0.3), 'Data tap detected: hostiles inbound');
  } },
};
const CONTRACT_TEMPLATES = Object.keys(CONTRACT_JOBS);

// Employers hire the work their brief already names. Every list still mixes jobs.
const HIRE_JOBS = {
  empire: ['relays', 'gate', 'assault', 'extract', 'holdout', 'sweep'],
  covenant: ['hunt', 'raid', 'extract', 'assault', 'bounty', 'gambit'],
  vesper: ['raid', 'hunt', 'extract', 'cache', 'recon', 'bounty'],
  kade: ['gate', 'assault', 'hunt', 'raid', 'holdout', 'sweep'],
  orun: ['relays', 'cache', 'extract', 'hunt', 'recon', 'holdout'],
  sablewake: ['hunt', 'raid', 'extract', 'cache', 'bounty', 'gambit'],
  meridian: ['relays', 'gate', 'extract', 'cache', 'recon', 'holdout'],
  brannoc: ['assault', 'gate', 'hunt', 'raid', 'sweep', 'holdout'],
  ilex: ['raid', 'cache', 'assault', 'gate', 'gambit', 'holdout'],
  quill: ['cache', 'extract', 'assault', 'raid', 'bounty', 'gambit'],
  hale: ['gate', 'assault', 'relays', 'raid', 'holdout', 'sweep'],
  nacre: ['cache', 'extract', 'raid', 'hunt', 'recon', 'gambit'],
  cinder: ['raid', 'assault', 'hunt', 'gate', 'sweep', 'bounty'],
  riven: ['gate', 'assault', 'hunt', 'extract', 'bounty', 'sweep'],
  glasswater: ['cache', 'extract', 'raid', 'gambit', 'recon'],
  ash: ['cache', 'raid', 'hunt', 'sweep', 'recon'],
  redwake: ['hunt', 'extract', 'raid', 'bounty', 'gambit'],
  survey: ['relays', 'extract', 'cache', 'recon', 'holdout'],
  pilgrim: ['gate', 'relays', 'hunt', 'holdout', 'extract'],
  reef: ['hunt', 'assault', 'raid', 'sweep', 'bounty'],
  debt: ['raid', 'gate', 'cache', 'bounty', 'gambit'],
  unsworn: CONTRACT_TEMPLATES,
};
const jobsFor = employer => HIRE_JOBS[employer] || CONTRACT_TEMPLATES;

// ---- Modifiers -----------------------------------------------------------------
const CONTRACT_MODS = {
  reserve: { name: 'Reserve on call', pay: 1.15, text: 'Reinforcements at 2:00 unless the comms mast falls', apply: c => {
    const at = c.sideSite();
    c.add('relay', at, 'mast', null, { mark: 'Comms mast' });
    c.wave({ time: 120 }, c.main, Math.max(1, c.full * 0.35), 'Enemy reserve has arrived', { unless: 'mast' });
    c.objectives.push({ type: 'destroy', tag: 'mast', deadline: 120, reward: 450, text: 'Cut the comms mast', intel: [at] });
  } },
  patrols: { name: 'Roving patrol', pay: 1.1, text: 'A patrol walks between the drop and the target', apply: c => {
    const a = c.site(c.f(0.6, 10), 3), b = c.site(c.f(0.6, -10), 3);
    c.squad(a, Math.max(1, c.full * 0.25), null, { route: [a, b] });
  } },
  veterans: { name: 'Veterans', pay: 1.15, text: 'Hardened crews with tougher hulls', apply: c => {
    for (const s of c.movers().slice(0, c.lance <= 2 ? 1 : 3)) c.order(s, { hull: (s[5]?.hull || 1) * 1.3, mark: s[5]?.mark || 'Veteran' });
  } },
  murk: { name: 'Murk', pay: 1.1, text: 'Sight cut by a quarter for both sides', apply: c => { c.field.sight = 0.75; } },
  alert: { name: 'High alert', pay: 1.1, text: 'Enemies chase from further out', apply: c => { c.field.aggro = 1.25; } },
  fuel: { name: 'Fuel stores', pay: 1.05, text: 'Explosive barrels crowd the field', apply: c => {
    for (const s of [c.main, c.site(c.f(0.6, 3), 3), c.site(c.f(0.8, -5), 3)]) for (let i = 0; i < 3; i++) c.add('barrel', c.near(s, 3));
  } },
  resupply: { name: 'Resupply', pay: 0.9, text: 'Repair crates drop along the way', apply: c => {
    const a = c.site(c.f(0.4, 4), 2), b = c.site(c.f(0.75, -4), 2);
    c.events.push({ when: { time: 20 }, crates: [a], note: 'Repair crate dropped ahead' });
    c.events.push({ when: { time: 75 }, crates: [b], note: 'Another repair crate dropped' });
  } },
  counter: { name: 'Counterattack', pay: 1.15, text: 'Losing a unit calls in a hunter team', apply: c => {
    const s = c.movers().find(r => !r[3]);
    const tag = s ? (s[3] = 'sentry') : c.movers()[0][3];
    if (s) c.order(s, { mark: 'Sentry' });
    c.wave({ lost: tag, delay: 8 }, s ? [s[1], s[2]] : c.main, Math.max(1, c.full * 0.3), 'Hunter team inbound');
  } },
};

// ---- Side objectives -------------------------------------------------------------
const CONTRACT_SIDES = {
  depot: c => c.job !== 'raid' && (() => {
    const at = c.site(c.near(c.main, 7), 3);
    c.add('depot', at, 'depot');
    return { type: 'destroy', tag: 'depot', reward: 500, text: 'Destroy the fuel depot', intel: [at] };
  })(),
  cache: c => !['cache', 'relays', 'extract'].includes(c.job) && { type: 'reach', at: c.sideSite(), reward: 500, text: 'Recover the supply cache' },
  noLosses: () => ({ type: 'noLosses', reward: 400, text: 'Lose no mechs' }),
  time: c => {
    const limit = (c.job === 'gate' || c.heat >= 6 ? 480 : 600) - (c.risk === 'low' ? 120 : 0);
    return { type: 'time', limit, reward: 700, text: `Win within ${formatTime(limit)}` };
  },
  courier: c => {
    const a = c.sideSite(), b = c.site(c.away(a, 12, 16), 3);
    c.add(c.cheapest(), a, 'courier', null, { route: [a, b], mark: 'Courier' });
    return { type: 'destroy', tag: 'courier', deadline: 150, reward: 650, text: 'Intercept the courier', intel: [a] };
  },
  tap: c => c.job !== 'holdout' && { type: 'secure', at: c.sideSite(), seconds: 15, reward: 600, text: 'Tap the listening post' },
  beacons: c => c.job !== 'recon' && { type: 'survey', points: [c.sideSite(), c.sideSite()], reward: 600, text: 'Check both downed beacons' },
  purge: c => {
    const n = c.spawns.filter(s => UNIT_TYPES[s[0]].weapon).length;
    return c.job !== 'sweep' && n >= 3 && { type: 'cull', need: n - 1, reward: 550, text: `Destroy ${n - 1} hostiles` };
  },
  armor: c => c.spawns.filter(s => s[0] === 'tank').length >= 2 && { type: 'destroyAll', unitType: 'tank', reward: 600, text: 'Destroy every tank' },
};

// ---- Builder -----------------------------------------------------------------------

const tileDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clampTile = (x, y) => [clamp(Math.round(x), 3, MAP_W - 4), clamp(Math.round(y), 3, MAP_H - 4)];
const unitName = type => UNIT_TYPES[type]?.name || proseCap(type);

const contractLance = () => (typeof mode !== 'undefined' && mode === 'run' && typeof lanceSize === 'function')
  ? Math.max(1, lanceSize()) : 4;

const contractDepth = depth => {
  if (Number.isFinite(depth)) return Math.max(0, depth | 0);
  if (typeof mode !== 'undefined' && mode === 'run') return campaign?.contractsWon || 0;
  return 0;
};

function contractPool(enemy, lance) {
  const kit = (FACTIONS[enemy]?.kit ?? ['raider']).filter(t => UNIT_TYPES[t]);
  const movers = kit.filter(t => UNIT_TYPES[t].kind !== 'structure');
  if (lance <= 2) {
    const light = movers.filter(t => !t.startsWith('kit') && t !== 'tank' && t !== 'brute');
    return light.length ? light : ['raider'];
  }
  const own = movers.filter(t => t.startsWith('kit'));
  const roster = [...own, ...own, ...(FACTION_ROSTERS[enemy] ?? [])];
  return [...(movers.length ? movers : ['raider']), ...roster];
}

function generateMission({ seed, world, employer, enemy, template, depth, standing, risk, mods, chain }) {
  const heat = contractDepth(depth);
  const job = CONTRACT_JOBS[template] ? template : 'assault';
  const spec = CONTRACT_JOBS[job];
  const tier = CONTRACT_RISKS[risk] ? risk : 'mid', odds = CONTRACT_RISKS[tier];
  // Separate streams, so depth and modifiers never reshuffle the ground.
  const stream = name => seededRandom(hashSeed(seed, world, employer, enemy, job, name));
  let rand = stream('ground');
  const any = list => list[Math.floor(rand() * list.length)];
  const w = worldById(world), hire = FACTIONS[employer], kit = FACTIONS[enemy]?.kit ?? [];
  const lance = Math.min(4, contractLance());

  const zone = any(DROP_ZONES), dx = Math.floor(rand() * 3) - 1, dy = Math.floor(rand() * 3) - 1;
  const start = zone.start.map(([x, y]) => clampTile(x + dx, y + dy)), drop = clampTile(zone.at[0] + dx, zone.at[1] + dy);

  const roads = [], clearings = [[...drop, 5]], carve = [], nodes = [drop], taken = start.map(t => [...t, 1]);
  const link = (a, b) => { if (tileDist(a, b) > 0) roads.push([...a, ...b]); };
  const nearestNode = p => nodes.reduce((best, n) => tileDist(n, p) < tileDist(best, p) ? n : best);
  const site = (p, r = 4) => {
    const at = clampTile(...p);
    if (!nodes.some(n => tileDist(n, at) === 0)) { link(nearestNode(at), at); nodes.push(at); }
    clearings.push([...at, r]);
    return at;
  };
  // A tile at least `gap` from `from` and `safe` from the drop, clear of other sites.
  const away = (from, gap, safe) => {
    let best = null, score = -1;
    for (let n = 0; n < 60; n++) {
      const p = clampTile(6 + rand() * 52, 6 + rand() * 36);
      const room = Math.min(...sites.map(s => tileDist(s, p)), 99);
      const s = Math.min(tileDist(p, from) / gap, tileDist(p, drop) / safe, room / 10);
      if (s >= 1) { sites.push(p); return p; }
      if (s > score) { score = s; best = p; }
    }
    sites.push(best);
    return best;
  };
  const sites = [];
  const main = away(drop, spec.far, spec.far);

  const len = tileDist(drop, main), ux = (main[0] - drop[0]) / len, uy = (main[1] - drop[1]) / len;
  const raw = (t, side) => [drop[0] + ux * len * t - uy * side, drop[1] + uy * len * t + ux * side];
  const f = (t, side) => clampTile(...raw(t, side));
  const biome = WORLD_BIOMES[world] ?? 'dust', ground = BIOMES[biome];
  const layout = any([...spec.layouts, any(ground.layouts)]);
  const flip = rand() < 0.5 ? 1 : -1;
  const r1 = p => p.map(v => Math.round(v * 10) / 10);
  LAYOUTS[layout].build({
    f: raw, flip,
    ring: (a, r) => [main[0] + (ux * Math.cos(a + PI) - uy * Math.sin(a + PI)) * r, main[1] + (uy * Math.cos(a + PI) + ux * Math.sin(a + PI)) * r],
    cut: (kind, a, b, r) => carve.push([kind, ...r1(a), ...r1(b), r]),
    via: stops => {
      let prev = drop;
      for (const s of [...stops.map(p => clampTile(...p)), main]) {
        link(prev, s);
        if (s !== main) { nodes.push(s); clearings.push([...s, 3]); }
        prev = s;
      }
    },
  });
  nodes.push(main);
  if (spec.open) taken.push([...main, 2]); // nothing stands on the spot itself
  clearings.push([...main, 6]);

  // Free tile near `p`, kept apart from what already stands there.
  const place = (p, gap) => {
    for (let r = 0; r < 9; r++) for (let k = 0; k < (r ? 12 : 1); k++) {
      const a = k / 12 * 2 * PI + r, t = clampTile(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r);
      if (taken.every(o => tileDist(o, t) >= Math.max(gap, o[2]))) {
        taken.push([...t, gap]);
        if (!clearings.some(([x, y, cr]) => tileDist([x, y], t) <= cr - 1)) {
          const home = clearings.reduce((best, o) => tileDist(o, t) < tileDist(best, t) ? o : best);
          if (tileDist(home, t) <= 8) home[2] = Math.ceil(tileDist(home, t)) + 1; // widen, rather than stub a road
          else site(t, 2);
        }
        return t;
      }
    }
    return site(p, 2);
  };
  const near = (p, r) => { const a = rand() * 2 * PI; return clampTile(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r); };
  const row = (type, p, tag, fit, orders) => {
    const s = UNIT_TYPES[type], fixed = s.kind === 'structure';
    const t = place(p, fixed ? (s.size > 20 ? 3.5 : 2) : 1.5);
    const out = [type, ...t];
    if (tag || fit || orders) out.push(tag ?? null);
    if (fit || orders) out.push(fit ?? null);
    if (orders) out.push({ ...orders });
    return out;
  };

  const pool = contractPool(enemy, lance);
  const doctrine = lance <= 2 ? 'line' : any(Object.keys(DOCTRINES));
  const weights = pool.map(t => DOCTRINES[doctrine].w[roleOf(t)]);
  const byCost = [...pool].sort((a, b) => threatOf(a) - threatOf(b));
  const pickUnit = left => {
    const ok = pool.map((t, i) => threatOf(t) <= left + 0.6 ? weights[i] : 0);
    let roll = rand() * ok.reduce((a, b) => a + b, 0);
    if (roll <= 0) return byCost[0];
    return pool[ok.findIndex(wt => (roll -= wt) <= 0)] ?? byCost[0];
  };
  const buy = (amount, least = 1) => {
    const out = [];
    for (let left = amount; out.length < least || left >= 0.6;) {
      const t = pickUnit(left);
      out.push(t); left -= threatOf(t);
      if (out.length >= 8) break;
    }
    return out;
  };

  const full = LANCE_BUDGET[lance] * (lance <= 2 ? spec.small ?? spec.force : spec.force) * odds.force;
  const c = {
    job, heat, lance, risk: tier, main, f, flip, full, budget: full, variant: rand(),
    spawns: [], objectives: [], events: [], field: {},
    any, site, away, near, pickUnit,
    keepClear: p => taken.push([...p, 2]),
    sideSite: () => site(away(drop, 14, 14), 3),
    spread: (n, safe) => [main, ...Array.from({ length: n - 1 }, () => {
      const s = site(away(main, 12, safe), 4);
      if (spec.open) taken.push([...s, 2]);
      return s;
    })],
    add: (...args) => { const r = row(...args); c.spawns.push(r); return r; },
    order: (r, o) => { r[3] ??= null; r[4] ??= null; r[5] = { ...r[5], ...o }; },
    barrels: (p, r = 3) => { c.add('barrel', near(p, r)); c.add('barrel', near(p, r)); },
    goal: o => c.objectives.push({ primary: true, ...o }),
    movers: () => c.spawns.filter(s => UNIT_TYPES[s[0]].kind !== 'structure'),
    cheapest: () => byCost[0],
    strongest: () => byCost.filter(t => roleOf(t) !== 'support').at(-1) ?? byCost.at(-1),
    squad: (p, amount, tag, orders, least = 1) => buy(amount, least).map(t => {
      c.budget -= threatOf(t);
      return c.add(t, near(p, 3), tag, null, orders);
    }),
    wave: (when, march, amount, note, extra = {}) => {
      const from = site(away(march, 14, 16), 3);
      c.events.push({ when, ...extra, march, note, spawns: buy(amount).map(t => row(t, from)) });
    },
  };

  rand = stream('force');
  if (spec.guns && lance >= 3) {
    const guns = lance >= 4 ? 2 : 1;
    for (let i = 0; i < guns; i++) { c.add('turret', near(main, 4.5)); c.budget -= THREAT.turret * 0.6; }
  }
  if (lance >= 3 && kit.includes('nest') && rand() < 0.6) { c.add('nest', near(main, 6)); c.budget -= THREAT.nest * 0.6; }
  spec.build(c);

  // Depth: escorts on top of the budget, then elites and a gun.
  rand = stream('depth');
  const hosts = c.movers();
  for (let i = 0; i < Math.min(4, Math.floor(heat / 2)); i++) {
    const h = hosts[i % hosts.length];
    c.add(lance <= 2 ? c.cheapest() : pickUnit(2), near([h[1], h[2]], 3));
  }
  if (spec.guns && lance >= 4 && heat >= 4) c.add('turret', near(main, 6));
  if (heat >= 6) {
    const elites = c.movers().filter(s => BODIES[s[0]] && !s[4]).slice(0, heat >= 9 ? 2 : 1);
    for (const s of elites) { s[3] ??= null; s[4] = eliteFit(s[0], any(ELITE_FITS)); c.order(s, { mark: s[5]?.mark || 'Ace' }); }
  }

  for (const o of c.objectives) if (o.type === 'cull') { // counted after the escorts join
    const n = c.movers().length;
    o.need = Math.max(2, n - Math.floor(n / 5));
    o.text = `Destroy ${o.need} hostiles`;
  }

  rand = stream('mods');
  const bag = Object.keys(CONTRACT_MODS);
  const want = Math.floor(odds.mods + rand() + (heat >= 5 ? 0.3 : 0));
  const rolled = mods ?? Array.from({ length: Math.min(2, want) }, () => bag.splice(Math.floor(rand() * bag.length), 1)[0]);
  for (const id of rolled) CONTRACT_MODS[id].apply(c);

  rand = stream('sides');
  const sideBag = Object.keys(CONTRACT_SIDES);
  for (let left = rand() < 0.5 ? 2 : 1; left > 0 && sideBag.length;) {
    const o = CONTRACT_SIDES[sideBag.splice(Math.floor(rand() * sideBag.length), 1)[0]](c);
    if (o) { c.objectives.push(o); left--; }
  }

  const pay = rolled.reduce((k, id) => k * CONTRACT_MODS[id].pay, odds.pay * (chain ? 1.2 : 1));
  const reward = Math.round((1100 + Math.floor(stream('pay')() * 500) + (hire?.kind === 'house' ? 0 : 150)) * pay);
  const prose = contractProse({
    seed, world, employer, enemy, template: job,
    standing: Number.isFinite(standing) ? standing : 0,
    depth: heat,
  });

  const count = c.spawns.filter(s => threatOf(s[0])).length;
  const intel = [
    [odds.name, `${count} hostile${count === 1 ? '' : 's'} sighted${c.events.some(e => e.spawns) ? ', more expected' : ''}`],
    [LAYOUTS[layout].name, `${ground.name}. ${LAYOUTS[layout].text}`],
    ...(lance >= 3 ? [[DOCTRINES[doctrine].name, DOCTRINES[doctrine].text]] : []),
    ...rolled.map(id => [CONTRACT_MODS[id].name, CONTRACT_MODS[id].text]),
    ...(chain ? [['Follow-up', `Presses the win at ${chain}. Pay +20%`]] : []),
  ];

  return {
    name: prose.name, summary: prose.summary, briefing: prose.briefing, reward,
    conditions: { ...w.conditions },
    layout, biome, doctrine, risk: tier, mods: rolled, intel,
    map: { seed: hashSeed(seed, world, job, enemy, 'map') || 1, roads, clearings, carve,
      biome: { rock: ground.rock, water: ground.water, scrub: ground.scrub } },
    start, spawns: c.spawns, objectives: c.objectives, events: c.events,
    ...(Object.keys(c.field).length && { field: c.field }),
  };
}
