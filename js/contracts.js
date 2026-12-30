// Contract missions: same shape as a MISSIONS row, built from seed + job + enemy kit.
// Jobs, layouts, biomes, doctrines, modifiers and side objectives are tables;
// generateMission fills one row. Battle events and spawn orders: director.js.

// ---- Tables ------------------------------------------------------------------

// Ground of each world and the layouts it favours. Look and terrain rule: FIELDCRAFT.
const BIOMES = {
  dust:    { name: 'Dust flats', layouts: ['steppe', 'steppe', 'badlands', 'canyonlands', 'crater', 'grid'] },
  crags:   { name: 'Crags', layouts: ['spine', 'spine', 'canyonlands', 'badlands', 'crater', 'glades'] },
  marsh:   { name: 'Marsh', layouts: ['delta', 'delta', 'archipelago', 'glades', 'coastline', 'steppe'] },
  woods:   { name: 'Overgrowth', layouts: ['glades', 'glades', 'delta', 'spine', 'steppe', 'coastline'] },
  foundry: { name: 'Slag fields', layouts: ['grid', 'grid', 'crater', 'badlands', 'spine', 'canyonlands'] },
  coast:   { name: 'Coast', layouts: ['coastline', 'coastline', 'archipelago', 'delta', 'grid'] },
};
const WORLD_BIOMES = {
  nightwell: 'woods', anvilreach: 'foundry', tidemark: 'coast', duskcut: 'crags', chartgate: 'marsh',
  ironvale: 'crags', magazine: 'foundry', ledgerbay: 'coast', wallhaven: 'foundry', pearlroad: 'dust',
  ashcrown: 'crags', splitkeep: 'crags', ashfall: 'dust', redwake: 'marsh', hallow: 'woods',
  range: 'dust', lattice: 'woods', ritefall: 'foundry',
};

// Whole-map templates that shape the ground before anything is placed (landform.js).
const LAYOUTS = LANDFORM.TEMPLATES;

const CONTRACT_RISKS = {
  // small: force and might against two mechs or fewer, where minimum squads flatten the budget.
  low:  { name: 'Routine', force: 0.8, pay: 1, mods: 0.25, small: { force: 0.65, might: 0.8 } },
  mid:  { name: 'Standard', force: 1, pay: 1.2, mods: 0.7, small: { force: 1.15, might: 1.05 } },
  high: { name: 'Hazardous', force: 1.3, pay: 1.6, mods: 1.5, small: { force: 1.5, might: 1.25 } },
};

// What each unit costs out of a contract's threat budget.
const THREAT = { raider: 1, tank: 1.6, viper: 1.5, hawk: 1.5, jammer: 1.3, brute: 2.8, turret: 1.6, nest: 2 };
const KIT_THREAT = { Scout: 1.8, Sniper: 2, Artillery: 1.8, Assault: 2.8 };
const threatOf = type => THREAT[type] ?? (String(type).startsWith('kit') ? KIT_THREAT[UNIT_TYPES[type].role] ?? 2 : 0);
const LANCE_BUDGET = [0, 1.2, 2.2, 5, 8]; // outside a run

// Contract Run curve. Forces follow what the lance is worth, ease in, and grow without end.
const RUN_CURVE = {
  worth: { hare: 0.9, bulwark: 1.2, lancer: 1, mortar: 1, raider: 0.4, brute: 1 },
  kitWorth: { Scout: 0.8, Sniper: 0.9, Artillery: 0.9, Assault: 1.1 },
  wear: 0.6,        // share of a mech's worth that rides on its condition
  gear: { armor: 0.03, weapons: 0.03, targeting: 0.01, actuators: 0.005, cooling: 0.01 }, // enemy might per upgrade level
  curve: [[0, 0], [0.8, 1.2], [1.5, 2.2], [3, 4.4], [4.1, 7.6], [7, 11]], // lance worth → threat budget
  par: [0, 0.8, 1.5, 3, 4.1], // worth each lance size is tuned for; half the gap moves enemy might
  ramp: { from: 0.9, might: 0.96, until: 5 }, // three mechs or more, early in a run
  grow: { after: 6, might: 0.02 },          // per win past the escorts
  pay: 0.03,                                 // per win
  escorts: 5,
};
const RESERVE_AT = { field: 45, mast: 60 }; // seconds until reinforcements

// How a force is made up: weight per role.
const DOCTRINES = {
  line:     { name: 'Line company', text: 'A mixed force', w: { light: 2, heavy: 2, support: 1, ranged: 1 } },
  swarm:    { name: 'Skirmishers', text: 'Many light, fast units', w: { light: 6, heavy: 0.5, support: 0.5, ranged: 1 } },
  hammer:   { name: 'Heavy column', text: 'Few, heavy units', w: { light: 0.7, heavy: 6, support: 0.5, ranged: 0.5 } },
  standoff: { name: 'Fire support', text: 'Long guns behind a thin screen', w: { light: 1.5, heavy: 0.7, support: 4, ranged: 4 }, force: 0.8, might: 0.93 },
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

// ---- Jobs ----------------------------------------------------------------------
// far: least distance from the drop. force: share of the budget (small: for two mechs or fewer). guns: turrets at the target.
// next: the follow-up a win can open. ground: analysed sites it prefers. shapes: LANDFORM.SHAPES it takes. built: preferred works. hold: main kept for its building.
const CONTRACT_JOBS = {
  assault: { hold: true, layouts: ['crater', 'grid', 'spine', 'delta'], ground: ['clearing'], shapes: ['push', 'push', 'long', 'ambush'], built: ['compound'], far: 24, force: 1, small: 0.6, guns: true, next: 'holdout', build: c => {
    c.add('bunker', c.main, 'bunker');
    c.barrels(c.main);
    if (c.heat >= 3 && c.variant < 0.5) {
      const post = c.post(0.55);
      c.squad(post, c.budget * 0.4, 'picket', { mark: 'Picket' });
      c.goal({ id: 'picket', type: 'destroy', tag: 'picket', text: 'Break the forward picket', intel: [post] });
      c.goal({ after: ['picket'], type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker', intel: [c.main] });
    } else c.goal({ type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker', intel: [c.main] });
    c.squad(c.main, c.budget);
  } },
  relays: { hold: true, layouts: ['glades', 'archipelago', 'steppe', 'badlands'], ground: ['clearing', 'deadend'], shapes: ['push', 'centre', 'loop'], far: 22, force: 1.1, small: 0.9, guns: true, next: 'assault', build: c => {
    const sites = c.spread(3, 16);
    sites.forEach((s, i) => { c.add('relay', s, 'relay'); c.squad(s, c.full / 3, null, null, i < 2 ? 1 : 0); });
    c.goal({ type: 'destroy', tag: 'relay', text: 'Destroy the relay towers', intel: sites });
    c.objectives.push({ type: 'reach', at: c.sideSite(['deadend']), reward: 500, text: 'Recover the supply cache' });
  } },
  cache: { open: true, layouts: ['canyonlands', 'badlands', 'glades', 'delta'], ground: ['deadend', 'deadend', 'clearing'], shapes: ['push', 'long', 'ambush'], far: 22, force: 1, guns: true, next: 'extract', build: c => {
    c.squad(c.main, c.budget);
    c.barrels(c.main, 3);
    c.goal({ type: 'reach', at: c.main, text: 'Recover the supply cache' });
  } },
  gate: { hold: true, layouts: ['spine', 'canyonlands', 'crater', 'badlands'], ground: ['clearing'], shapes: ['push', 'push', 'long'], built: ['compound'], far: 28, force: 1, small: 0.6, guns: true, next: 'bounty', build: c => {
    const post = c.post(0.5);
    c.squad(post, c.budget * 0.5, 'gate', { mark: 'Gate guard' });
    c.add('bunker', c.main, 'bunker');
    c.barrels(c.main);
    c.squad(c.main, c.budget, null, null, c.lance <= 2 ? 0 : 1);
    c.goal({ id: 'gate', type: 'destroy', tag: 'gate', text: 'Break the gate guard', intel: [post] });
    c.goal({ after: ['gate'], type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker', intel: [c.main] });
  } },
  raid: { hold: true, layouts: ['grid', 'archipelago', 'steppe', 'coastline'], ground: ['clearing'], shapes: ['push', 'centre', 'loop', 'ambush'], far: 22, force: 0.9, guns: true, next: 'hunt', build: c => {
    const sites = c.spread(c.lance <= 2 ? 2 : 3, 16);
    for (const s of sites) { c.add('depot', s, 'depot'); c.barrels(s, 3); c.squad(s, c.budget / sites.length); }
    c.goal({ type: 'destroy', tag: 'depot', text: 'Destroy the fuel depots', intel: sites });
  } },
  hunt: { layouts: ['steppe', 'delta', 'glades', 'coastline'], ground: ['clearing', 'choke'], shapes: ['push', 'loop', 'long'], far: 22, force: 1, next: 'bounty', build: c => {
    const sites = c.spread(c.lance <= 2 ? 2 : 3, 18);
    sites.forEach((s, i) => {
      const route = [s, sites[(i + 1) % sites.length]];
      const share = c.full / sites.length;
      const lead = c.add(c.pickUnit(share), c.near(s, 2), 'hunt', null, { route, mark: 'Quarry' });
      if (c.lance >= 3) c.squad(s, share - threatOf(lead[0]), null, { route }, 0);
    });
    c.goal({ type: 'destroy', tag: 'hunt', text: 'Destroy the marked patrol', intel: sites });
  } },
  extract: { open: true, layouts: ['canyonlands', 'delta', 'glades', 'grid'], ground: ['deadend', 'clearing'], shapes: ['loop', 'loop', 'push', 'long'], far: 24, force: 1, next: 'holdout', build: c => {
    c.squad(c.main, c.budget * 0.55);
    const lift = c.major(c.away(c.main, 18, 8, 'lift'), 4);
    c.keepClear(lift);
    c.goal({ id: 'cargo', type: 'reach', at: c.main, text: 'Recover the stranded cargo' });
    c.goal({ after: ['cargo'], type: 'reach', at: lift, text: 'Carry it to the lift point' });
    c.wave({ after: 'cargo', delay: 4 }, c.main, Math.max(1, c.budget), 'Alarm raised: a response force is inbound');
  } },
  holdout: { open: true, layouts: ['crater', 'steppe', 'archipelago', 'grid'], ground: ['clearing'], shapes: ['centre', 'push', 'ambush'], built: ['trenches'], far: 18, force: 1.1, next: 'sweep', build: c => {
    c.squad(c.main, c.budget * 0.35);
    const seconds = 30 + Math.min(20, c.heat * 3) + (c.lance >= 3 ? 10 : 0);
    c.goal({ id: 'uplink', type: 'secure', at: c.main, seconds, text: `Hold the uplink for ${seconds}s` });
    const share = Math.max(1, c.budget / 2);
    c.wave({ held: 'uplink', share: 0.1 }, c.main, share, 'Uplink live: hostiles inbound');
    c.wave({ held: 'uplink', share: 0.55 }, c.main, share, 'Second wave closing on the uplink');
    c.events.push({ when: { held: 'uplink', share: 0.5 }, crates: [c.near(c.main, 2)], note: 'Supplies dropped at the uplink' });
  } },
  recon: { open: true, layouts: ['glades', 'archipelago', 'canyonlands', 'coastline'], ground: ['choke', 'ford', 'deadend', 'clearing'], shapes: ['loop', 'centre', 'push'], far: 20, force: 0.9, next: 'raid', build: c => {
    const points = c.spread(c.lance <= 2 ? 3 : 4, 14);
    points.forEach((p, i) => c.squad(p, c.budget / points.length, null, i % 2 ? { route: [p, points[i - 1]] } : null, i < 2 ? 1 : 0));
    c.goal({ type: 'survey', points, text: 'Survey the marked sites' });
  } },
  bounty: { layouts: ['crater', 'canyonlands', 'badlands', 'spine'], ground: ['clearing', 'deadend'], shapes: ['push', 'long', 'ambush'], far: 24, force: 1, next: 'sweep', build: c => {
    const type = c.strongest();
    const hull = c.lance <= 2 ? 1.6 : 1.5;
    c.budget -= threatOf(type) * hull;
    const back = c.site(c.f(0.85, 8 * c.flip), 3);
    c.add(type, c.main, 'boss', c.heat >= 2 && BODIES[type] ? eliteFit(type, c.any(ELITE_FITS)) : null,
      { hull, mark: 'Commander', ...(c.variant < 0.5 && { route: [c.main, back] }) });
    c.squad(c.main, c.budget);
    c.goal({ type: 'destroy', tag: 'boss', text: `Destroy the enemy commander (${unitName(type)})`, intel: [c.main] });
  } },
  sweep: { layouts: ['steppe', 'delta', 'badlands', 'grid'], ground: ['clearing'], shapes: ['centre', 'push', 'loop', 'ambush'], far: 22, force: 1.2, next: 'gate', build: c => {
    const sites = c.spread(3, 18);
    for (const s of sites) c.squad(s, c.full / sites.length);
    c.goal({ type: 'cull', need: 1, text: '', intel: sites });
  } },
  gambit: { hold: true, layouts: ['coastline', 'spine', 'steppe', 'archipelago'], ground: ['clearing'], shapes: ['push', 'centre', 'long'], far: 22, force: 1, next: 'relays', build: c => {
    const other = c.major(c.away(c.main, 16, 18, 'other'), 5);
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
  reserve: { name: 'Reserve on call', pay: 1.15, text: `Reinforcements at ${formatTime(RESERVE_AT.mast)} unless the comms mast falls`, apply: c => {
    const at = c.sideSite();
    c.add('relay', at, 'mast', null, { mark: 'Comms mast' });
    c.wave({ time: RESERVE_AT.mast }, c.main, Math.max(1, c.full * 0.35), 'Enemy reserve has arrived', { unless: 'mast' });
    c.objectives.push({ type: 'destroy', tag: 'mast', deadline: RESERVE_AT.mast, reward: 450, text: 'Cut the comms mast', intel: [at] });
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
// Seconds a brisk win takes per job with a full lance.
const CONTRACT_PAR = { assault: 135, relays: 195, cache: 70, gate: 120, raid: 140, hunt: 65, extract: 110, holdout: 115, recon: 85, bounty: 95, sweep: 85, gambit: 65 };
const CONTRACT_SIDES = {
  depot: c => c.job !== 'raid' && (() => {
    const at = c.site(c.near(c.main, 7), 3);
    c.add('depot', at, 'depot');
    return { type: 'destroy', tag: 'depot', reward: 500, text: 'Destroy the fuel depot', intel: [at] };
  })(),
  cache: c => !['cache', 'relays', 'extract'].includes(c.job) && { type: 'reach', at: c.sideSite(['deadend']), reward: 500, text: 'Recover the supply cache' },
  noLosses: () => ({ type: 'noLosses', reward: 400, text: 'Lose no mechs' }),
  time: c => {
    const limit = Math.round(CONTRACT_PAR[c.job] * (c.lance <= 2 ? 0.85 : 1) / 5) * 5 + (c.heat >= 6 ? 20 : 0) + (c.risk === 'low' ? 10 : 0);
    return { type: 'time', limit, reward: 500, text: `Win within ${formatTime(limit)}` };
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

const inRun = () => typeof mode !== 'undefined' && mode === 'run' && runLance();

function mechWorth(id) {
  const type = mechType(id), R = RUN_CURVE;
  const base = R.worth[type] ?? R.kitWorth[UNIT_TYPES[type]?.role] ?? 1;
  const parts = Object.values(campaign.damage?.[id]?.parts || {});
  const share = parts.length ? parts.reduce((s, p) => s + clamp(p.share || 0, 0, 1), 0) / parts.length : 1;
  return base * (1 - R.wear + R.wear * share);
}
const round2 = n => Math.round(n * 100) / 100;
const lanceWorth = () => round2(lanceIds().reduce((s, id) => s + mechWorth(id), 0));
const lanceGear = () => lanceIds().reduce((s, id) => s + Object.entries(RUN_CURVE.gear).reduce((g, [k, v]) => g + levelOf(id, k) * v, 0), 0) / lanceSize();
const lanceStamp = () => lanceSize() + ':' + lanceWorth() + ':' + round2(lanceGear());

function worthBudget(worth) {
  const pts = RUN_CURVE.curve;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (worth <= x1 || i === pts.length - 1) return y0 + (y1 - y0) * (worth - x0) / (x1 - x0);
  }
}

// Budget and enemy might for one run contract.
function runScale(lance, heat, odds, doctrine) {
  const R = RUN_CURVE, big = lance >= 3, ease = big ? Math.min(1, heat / R.ramp.until) : 1;
  const mix = from => from + (1 - from) * ease, d = DOCTRINES[doctrine];
  const worth = lanceWorth(), fit = clamp(1 + (worth / R.par[lance] - 1) * 0.5, 0.8, 1.15);
  return {
    fit,
    budget: worthBudget(worth) * mix(R.ramp.from) * (big ? odds.force : odds.small.force) * (d.force ?? 1),
    might: round2(mix(R.ramp.might) * (big ? 1 : odds.small.might) * (d.might ?? 1) * fit * (1 + lanceGear())
      * (1 + Math.max(0, heat - R.grow.after) * R.grow.might)),
  };
}

function generateMission({ seed, world, employer, enemy, template, depth, standing, risk, mods, chain, site: fieldSite = {} }) {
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

  const opts = fieldSite || {};
  const biome = LANDFORM.known(BIOMES, opts.biome) ? opts.biome : WORLD_BIOMES[world] ?? 'dust', ground = BIOMES[biome];
  const layout = LANDFORM.chooseLayout(spec.layouts, ground.layouts, opts, rand);
  const land = LANDFORM.plan({ rand, later: stream('place'), layout, biome, spec, opts });
  const { start, main, f, flip, site, away, keepClear } = land;
  if (spec.open) keepClear(main); // nothing stands on the spot itself
  const place = (p, gap, s) => land.place(p, gap, !!(s.weapon || s.aggro), s.kind === 'structure');
  const near = (p, r) => { const a = rand() * 2 * PI; return clampTile(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r); };
  const row = (type, p, tag, fit, orders) => {
    const s = UNIT_TYPES[type], fixed = s.kind === 'structure';
    const t = place(p, fixed ? (s.size > 20 ? 3.5 : 2) : 1.5, s);
    const out = [type, ...t];
    if (tag || fit || orders) out.push(tag ?? null);
    if (fit || orders) out.push(fit ?? null);
    if (orders) out.push({ ...orders });
    return out;
  };

  const pool = contractPool(enemy, lance);
  const doctrine = lance <= 2 ? 'line' : LANDFORM.known(DOCTRINES, opts.doctrine) ? opts.doctrine : any(Object.keys(DOCTRINES));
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

  const scale = inRun() ? runScale(lance, heat, odds, doctrine) : { budget: LANCE_BUDGET[lance] * odds.force, might: 1 };
  const full = scale.budget * (lance <= 2 ? spec.small ?? spec.force : spec.force) * (opts.force > 0 && Number.isFinite(opts.force) ? opts.force : 1);
  const c = {
    job, heat, lance, risk: tier, main, f, flip, full, budget: full, variant: rand(),
    spawns: [], objectives: [], events: [], field: {},
    any, site, away, near, pickUnit, post: land.post, major: land.major,
    keepClear,
    sideSite: likes => { const s = land.sideSite(likes); keepClear(s); return s; },
    spread: (n, safe) => { const s = land.spread(n, safe); if (spec.open) s.slice(1).forEach(keepClear); return s; },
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
      const from = site(away(march, 14, 16, 'wave'), 3);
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
  const escorts = inRun() && lance >= 3 ? Math.round(Math.min(RUN_CURVE.escorts, Math.floor(heat / 2)) * scale.fit * (DOCTRINES[doctrine].force ?? 1))
    : Math.min(4, Math.floor(heat / 2));
  for (let i = 0; i < escorts; i++) {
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
  if (opts.reserve) c.wave({ time: RESERVE_AT.field }, c.main, Math.max(1, c.full * 0.35), 'Enemy reserve has arrived');

  rand = stream('sides');
  const sideBag = Object.keys(CONTRACT_SIDES);
  for (let left = rand() < 0.5 ? 2 : 1; left > 0 && sideBag.length;) {
    const o = CONTRACT_SIDES[sideBag.splice(Math.floor(rand() * sideBag.length), 1)[0]](c);
    if (o) { c.objectives.push(o); left--; }
  }

  if (scale.might !== 1) c.field.might = scale.might;
  const map = landformFinish(land, c, opts);
  const pay = rolled.reduce((k, id) => k * CONTRACT_MODS[id].pay, odds.pay * (chain ? 1.2 : 1) * (1 + heat * RUN_CURVE.pay));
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
    ...landformIntel(map.landform, land.shape),
    ...(lance >= 3 ? [[DOCTRINES[doctrine].name, DOCTRINES[doctrine].text]] : []),
    ...rolled.map(id => [CONTRACT_MODS[id].name, CONTRACT_MODS[id].text]),
    ...(inRun() && heat > RUN_CURVE.grow.after ? [['Seasoned foes', `Hulls and guns +${Math.round((heat - RUN_CURVE.grow.after) * RUN_CURVE.grow.might * 100)}%`]] : []),
    ...(chain ? [['Follow-up', `Presses the win at ${chain}. Pay +20%`]] : []),
    ...(Array.isArray(opts.notes) ? opts.notes.filter(Array.isArray).map(([a, b]) => [a, b]) : []),
  ];

  return {
    name: prose.name, summary: prose.summary, briefing: prose.briefing, reward,
    conditions: { ...w.conditions },
    layout, biome, doctrine, risk: tier, mods: rolled, intel, foe: enemy, shape: land.shape,
    map: { seed: hashSeed(seed, world, job, enemy, 'map') || 1, ...map },
    start, spawns: c.spawns, objectives: c.objectives, events: c.events,
    ...(Object.keys(c.field).length && { field: c.field }),
  };
}
