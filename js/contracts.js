// Contract missions: same shape as a MISSIONS row, built from seed + template + enemy kit.

const CONTRACT_TEMPLATES = ['assault', 'relays', 'cache', 'gate'];

const START_TILES = [[5, 42], [7, 43], [4, 40], [8, 41]];

// Map is 64×48, so only mirrors (and 180°) keep tiles on the grid.
const flipTile = (x, y, flipX, flipY) => [flipX ? MAP_W - 1 - x : x, flipY ? MAP_H - 1 - y : y];

function orientMission(mission, flipX, flipY) {
  if (!flipX && !flipY) return mission;
  const tile = ([x, y]) => flipTile(x, y, flipX, flipY);
  mission.start = mission.start.map(tile);
  mission.map.roads = mission.map.roads.map(([x1, y1, x2, y2]) => [...tile([x1, y1]), ...tile([x2, y2])]);
  mission.map.clearings = mission.map.clearings.map(([x, y, r]) => [...tile([x, y]), r]);
  mission.spawns = mission.spawns.map(s => {
    const [tx, ty] = tile([s[1], s[2]]);
    return [s[0], tx, ty, ...s.slice(3)];
  });
  for (const o of mission.objectives) if (o.at) o.at = tile(o.at);
  return mission;
}

const contractLance = () => (typeof mode !== 'undefined' && mode === 'run' && typeof lanceSize === 'function')
  ? Math.max(1, lanceSize()) : 4;

const contractDepth = depth => {
  if (Number.isFinite(depth)) return Math.max(0, depth | 0);
  if (typeof mode !== 'undefined' && mode === 'run') return campaign?.contractsWon || 0;
  return 0;
};

function generateMission({ seed, world, employer, enemy, template, depth, standing }) {
  const heat = contractDepth(depth);
  const rand = seededRandom(hashSeed(seed, world, employer, enemy, template));
  const w = worldById(world), foe = FACTIONS[enemy], job = FACTIONS[employer];
  const kit = (foe?.kit ?? ['raider']).filter(t => UNIT_TYPES[t]);
  const lance = contractLance();
  const light = kit.filter(t => !['brute', 'tank', 'bunker', 'nest', 'turret'].includes(t) && !String(t).startsWith('kit'));
  const pool = lance <= 2 ? (light.length ? light : ['raider']) : kit;
  const pick = () => pool[Math.floor(rand() * pool.length)];
  const used = new Set();
  const take = (x, y) => {
    let tx = clamp(Math.round(x), 2, MAP_W - 3), ty = clamp(Math.round(y), 2, MAP_H - 3);
    for (let n = 0; n < 40; n++) {
      const key = tx + ',' + ty;
      if (!used.has(key)) { used.add(key); return [tx, ty]; }
      tx = clamp(tx + (n % 2 ? 1 : -1), 2, MAP_W - 3);
      ty = clamp(ty + (n % 3 ? 0 : 1), 2, MAP_H - 3);
    }
    used.add(tx + ',' + ty);
    return [tx, ty];
  };
  for (const [x, y] of START_TILES) used.add(x + ',' + y);

  const spawns = [], objectives = [];
  let roads, clearings;
  const add = (type, x, y, tag) => { const [tx, ty] = take(x, y); spawns.push(tag ? [type, tx, ty, tag] : [type, tx, ty]); };

  if (template === 'relays') {
    const posts = [[40, 12], [56, 32], [24, 40]];
    roads = [[6, 42, 40, 12], [40, 12, 56, 32], [6, 42, 24, 40], [24, 40, 56, 32], [24, 40, 40, 12]];
    clearings = [[6, 42, 5], [40, 12, 4], [56, 32, 4], [24, 40, 4], [32, 26, 2]];
    posts.forEach(([x, y]) => add('relay', x, y, 'relay'));
    posts.forEach(([x, y], i) => {
      add(pick(), x - 2, y + 2);
      if (lance >= 3 || i === 0) add('turret', x + 2, y - 1);
    });
    add(pick(), 32, 26);
    if (lance >= 3) add(pick(), 33, 27);
    objectives.push({ primary: true, type: 'destroy', tag: 'relay', text: 'Destroy the relay towers' });
    objectives.push({ type: 'reach', at: [32, 26], reward: 500, text: 'Recover the supply cache' });
  } else if (template === 'cache') {
    roads = [[6, 42, 32, 26], [32, 26, 56, 8]];
    clearings = [[6, 42, 5], [32, 26, 4], [56, 8, 4]];
    add(pick(), 30, 24); add(pick(), 34, 28);
    if (lance >= 3) add(pick(), 40, 20);
    if (lance >= 3) add('turret', 36, 22);
    if (lance >= 4) add(pick(), 48, 14);
    add('barrel', 31, 27); add('barrel', 33, 25);
    objectives.push({ primary: true, type: 'reach', at: [32, 26], text: 'Recover the supply cache' });
    objectives.push({ type: 'noLosses', reward: 400, text: 'Lose no mechs' });
  } else if (template === 'gate') {
    roads = [[6, 42, 32, 44], [32, 44, 18, 24], [18, 24, 32, 7], [32, 44, 46, 24], [46, 24, 32, 7], [6, 42, 32, 7]];
    clearings = [[6, 42, 5], [32, 44, 5], [32, 6, 7]];
    add('bunker', 32, 5, 'bunker');
    if (lance >= 3) add('turret', 27, 9);
    if (lance >= 3) add('turret', 37, 9);
    if (lance >= 4) { add('turret', 28, 13); add('turret', 36, 13); }
    add(pick(), 30, 11);
    if (lance >= 3) add(pick(), 34, 11);
    if (lance >= 4) { add(pick(), 25, 30); add(pick(), 39, 30); }
    add('barrel', 29, 9); add('barrel', 35, 9);
    objectives.push({ primary: true, type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker' });
    objectives.push({ type: 'time', limit: 600, reward: 700, text: 'Win within 10:00' });
  } else {
    roads = [[6, 42, 30, 26], [30, 26, 56, 7], [6, 42, 50, 38], [50, 38, 56, 7]];
    clearings = [[6, 42, 5], [56, 7, 6]];
    add('bunker', 57, 6, 'bunker');
    if (lance >= 3) add('turret', 51, 6);
    if (lance >= 3) add('turret', 57, 12);
    if (lance >= 4) add('turret', 51, 12);
    add(pick(), 22, 30);
    if (lance >= 3) add(pick(), 38, 18);
    if (lance >= 3) add(pick(), 46, 38);
    if (lance >= 4) { add(pick(), 52, 16); add(pick(), 40, 18); }
    add('barrel', 50, 9); add('barrel', 30, 27);
    if (kit.includes('depot') || rand() < 0.4) add('depot', 44, 9, 'depot');
    objectives.push({ primary: true, type: 'destroy', tag: 'bunker', text: 'Destroy the command bunker' });
    if (spawns.some(s => s[3] === 'depot')) objectives.push({ type: 'destroy', tag: 'depot', reward: 500, text: 'Destroy the fuel depot' });
    else objectives.push({ type: 'noLosses', reward: 400, text: 'Lose no mechs' });
  }

  const kitSpawns = lance >= 4 ? Math.floor(rand() * 2) : 0;
  for (let i = 0; i < kitSpawns; i++) add(pick(), 20 + rand() * 24, 16 + rand() * 16);
  const extra = Math.min(4, Math.floor(heat / 2));
  const hosts = spawns.filter(s => !['barrel', 'depot', 'bunker', 'relay', 'turret'].includes(s[0]));
  for (let i = 0; i < extra; i++) {
    const host = hosts[i % Math.max(1, hosts.length)];
    if (host) add(pick(), host[1] + 2, host[2] + (i % 2 ? 2 : -2));
    else add(pick(), 32, 26);
  }

  const standingPay = 1; // caller scales by standing
  const reward = Math.round((1100 + Math.floor(rand() * 500) + (job?.kind === 'house' ? 0 : 150)) * standingPay);
  const prose = contractProse({
    seed, world, employer, enemy, template,
    standing: Number.isFinite(standing) ? standing : 0,
    depth: heat,
  });

  const orient = hashSeed(seed, world, template, 'orient') % 4;
  return orientMission({
    name: prose.name, summary: prose.summary, briefing: prose.briefing, reward,
    conditions: { ...w.conditions },
    map: { seed: hashSeed(seed, world, template, 'map'), roads, clearings },
    start: START_TILES.map(t => t.slice()),
    spawns, objectives,
  }, orient & 1, orient & 2);
}
