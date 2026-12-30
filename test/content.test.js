// Content tables must agree with each other, so new units, missions, objectives and
// upgrades can be added as data with a clear error instead of a broken battle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGame, root } = require('./harness');

// Runs inside the game; returns a list of problems.
const VALIDATE = `{
  const problems = [], bad = msg => problems.push(msg);
  const KINDS = ['mech', 'vehicle', 'structure'], WEAPON_KINDS = ['mg', 'cannon', 'laser', 'mortar'];
  const plated = a => !!a && ['front', 'side', 'rear', 'top'].every(f => a[f] >= 0);
  const tileOk = ([x, y]) => Number.isInteger(x) && Number.isInteger(y) && inBounds(x, y);
  const positive = (where, obj, ...keys) => keys.forEach(k => { if (!(obj[k] > 0)) bad(where + ': ' + k + ' must be > 0'); });

  for (const [type, u] of Object.entries(UNIT_TYPES)) {
    const where = 'unit ' + type;
    if (!KINDS.includes(u.kind)) bad(where + ': kind ' + u.kind);
    if (!RIGS[type]) bad(where + ': no RIGS entry');
    if (!MODELS[type]) bad(where + ': no MODELS entry');
    positive(where, u, 'maxHp', 'size');
    if (u.weapon) {
      if (!WEAPON_KINDS.includes(u.weapon)) bad(where + ': unknown weapon ' + u.weapon);
      positive(where, u, 'range', 'damage', 'reload');
      if (u.weapon !== 'laser') positive(where, u, 'projectileSpeed');
    }
    if (u.kind !== 'structure') positive(where, u, 'speed');
    if (u.kind !== 'mech' && !(plated(u.armor) && u.depth >= 0)) bad(where + ': needs armor faces and depth');
    if (u.weapon && !(WEAPONS[u.weapon]?.pen > 0)) bad(where + ': weapon ' + u.weapon + ' needs pen');
    for (const item of u.salvage ?? []) if (!ITEMS[item]) bad(where + ': unknown salvage ' + item);
    // Vehicles and structures carry missile kit as fixed gear (mechs: BODIES modules).
    for (const [role, g] of Object.entries(u.gear ?? {})) {
      const label = where + ' gear ' + role;
      if (u.kind === 'mech' || !['launcher', 'droneBay', 'jammer', 'pd'].includes(role)) bad(label + ': not allowed');
      if (role === 'launcher' && !(MUNITIONS[g.munition] && g.ammo > 0 && g.salvo > 0 && g.reload > 0)) bad(label + ': needs a munition, ammo, salvo and reload');
      // It only fires while its gun engages, so its own range must reach as far as its rockets.
      if (role === 'launcher' && MUNITIONS[g.munition] && !(u.weapon && u.range >= MUNITIONS[g.munition].minRange)) bad(label + ': needs a gun reaching past minRange');
      if (role === 'droneBay' && !(DRONES[g.kind] && g.ammo > 0)) bad(label + ': needs a drone kind and ammo');
    }
  }
  for (const type of ROSTER) {
    const u = UNIT_TYPES[type];
    if (!u) { bad('roster ' + type + ': not in UNIT_TYPES'); continue; }
    if (!u.name || !u.role) bad('roster ' + type + ': needs name and role');
    positive('roster ' + type, u, 'sight');
    if (!(POWER_SUPPLY[type] > 0)) bad('roster ' + type + ': no POWER_SUPPLY');
  }
  for (const [type, u] of Object.entries(UNIT_TYPES))
    if (!ROSTER.includes(type) && u.kind !== 'structure') positive('enemy ' + type, u, 'aggro');

  // Mech bodies: parts, modules, and the model drawing each part.
  for (const [weaponKey, mix] of Object.entries(WEAPON_DAMAGE)) {
    const total = Object.entries(mix).reduce((sum, [t, share]) => { if (!DAMAGE_TYPES.includes(t)) bad('damage ' + weaponKey + ': unknown type ' + t); return sum + share; }, 0);
    if (Math.abs(total - 1) > 1e-9) bad('damage ' + weaponKey + ': shares sum to ' + total);
  }
  for (const w of WEAPON_KINDS) if (!WEAPON_DAMAGE[w]) bad('weapon ' + w + ': no WEAPON_DAMAGE');
  for (const [type, u] of Object.entries(UNIT_TYPES)) {
    const body = BODIES[type], where = 'body ' + type;
    if ((u.kind === 'mech') !== !!body) { bad(where + ': mechs, and only mechs, need a BODIES row'); continue; }
    if (!body) continue;
    const parts = body.parts, resistOk = (w, r = {}) => Object.keys(r).forEach(t => { if (!DAMAGE_TYPES.includes(t)) bad(w + ': resist to unknown type ' + t); });
    if (!parts.torso || parts.torso.parent) bad(where + ': needs a torso with no parent');
    for (const [id, p] of Object.entries(parts)) {
      if (p.parent && !parts[p.parent]) bad(where + ' part ' + id + ': unknown parent ' + p.parent);
      if (!(p.hp > 0)) bad(where + ' part ' + id + ': hp must be > 0');
      if (!SIDES.some(s => p.faces?.[s] > 0)) bad(where + ' part ' + id + ': can never be hit');
      const [bx, by, bz] = p.box || [], [, py, pz] = p.at || [];
      if (!(bx > 0 && by > 0 && bz > 0)) bad(where + ' part ' + id + ': needs a box');
      else if (Math.abs(py) + by > 1 + 1e-9 || pz - bz < -1e-9 || pz + bz > RIGS[type].topHeight + 1e-9)
        bad(where + ' part ' + id + ': box sticks out of the hit cylinder');
      if (!(plated(p.armor) && p.depth > 0)) bad(where + ' part ' + id + ': needs armor faces and depth');
      const [x, y, w, h] = p.doll || [];
      if (!(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 32 && y + h <= 44)) bad(where + ' part ' + id + ': doll rect off the 32×44 doll');
      resistOk(where + ' part ' + id, p.resist);
    }
    if (!body.mounts) bad(where + ': needs mounts');
    for (const [id, mount] of Object.entries(body.mounts || {})) {
      if (!parts[mount.part]) bad(where + ' mount ' + id + ': unknown part ' + mount.part);
      if (!MODULE_ROLES[mount.accepts] && mount.accepts !== 'weapon') bad(where + ' mount ' + id + ': unknown accepts ' + mount.accepts);
      if (mount.stock && !ITEMS[mount.stock]) bad(where + ' mount ' + id + ': unknown stock ' + mount.stock);
      if (mount.stock && ITEMS[mount.stock].role !== mount.accepts) bad(where + ' mount ' + id + ': stock role');
      if (mount.accepts === 'droneBay' && !(mount.kinds?.length && mount.kinds.every(k => DRONES[k]))) bad(where + ' mount ' + id + ': droneBay needs kinds');
      if (mount.stock && mount.kinds && !mount.kinds.includes(ITEMS[mount.stock].kind)) bad(where + ' mount ' + id + ': stock kind');
    }
    const mods = Object.entries(body.modules);
    if (body.modules.reactor?.role !== 'reactor' || body.modules.reactor.part !== 'torso') bad(where + ': needs a reactor in the torso');
    if (!mods.some(([, m]) => m.role === 'weapon') && u.weapon) bad(where + ': armed but no weapon module');
    for (const [id, m] of mods) {
      if (!parts[m.part]) bad(where + ' module ' + id + ': unknown part ' + m.part);
      if (!MODULE_ROLES[m.role]) bad(where + ' module ' + id + ': unknown role ' + m.role);
      if (!(m.hp > 0)) bad(where + ' module ' + id + ': hp must be > 0');
      if (m.role === 'launcher' && !(MUNITIONS[m.munition] && m.ammo > 0 && m.salvo > 0 && m.reload > 0 && m.cookoff > 0
        && m.heat > 0 && m.heat / HEAT.capacity.module < HEAT.limit * HEAT.hold))
        bad(where + ' module ' + id + ': launcher needs a munition, ammo, salvo, reload, cookoff and heat below hold');
      // A mech chasing a target stops at 0.85 × its range: its rockets must reach from there.
      if (m.role === 'launcher' && MUNITIONS[m.munition] && !(MUNITIONS[m.munition].range >= u.range * 0.85))
        bad(where + ' module ' + id + ': ' + m.munition + ' cannot reach from where the mech stops');
      if (m.role === 'weapon' && !(RIGS[type]?.muzzles[m.muzzle])) bad(where + ' module ' + id + ': no RIGS muzzle ' + m.muzzle);
      if (m.role === 'weapon' && !(m.heat > 0 && m.heat / HEAT.capacity.module < HEAT.limit * HEAT.hold))
        bad(where + ' module ' + id + ': heat per shot must be > 0 and below the hold threshold');
      resistOk(where + ' module ' + id, m.resist);
    }
    const rigLegs = RIGS[type]?.legs?.map(l => typeof l === 'string' ? l : l.id) || (RIGS[type]?.hipHeight ? ['legL', 'legR'] : []);
    const drawn = typeof MODELS[type] === 'object' && typeof MODELS[type] !== 'function' ? [...Object.keys(MODELS[type]), ...rigLegs] : [];
    if (drawn.sort().join() !== Object.keys(parts).sort().join()) bad(where + ': MODELS parts [' + drawn + '] differ from BODIES parts [' + Object.keys(parts).sort() + ']');
    if (!GAITS[RIGS[type]?.gait]) bad(where + ': needs a RIGS gait');
  }

  for (const [id, item] of Object.entries(ITEMS)) {
    const where = 'item ' + id;
    if (!item.name) bad(where + ': needs a name');
    if (!MODULE_ROLES[item.role]) bad(where + ': unknown role ' + item.role);
    if (!(item.hp > 0)) bad(where + ': hp must be > 0');
    if (item.role === 'weapon' && !(WEAPON_KINDS.includes(item.kind) && item.damage > 0 && item.reload > 0 && item.range > 0 && item.heat > 0))
      bad(where + ': weapon needs kind, damage, reload, range and heat');
    if (item.role === 'droneBay' && !(DRONES[item.kind] && item.ammo > 0)) bad(where + ': needs a drone kind and ammo');
    if (!SCRAP_CORES.includes(id) && !(item.price > 0)) bad(where + ': keepable items need a price');
    if (item.rare && (item.shop || !SCRAP_BUILDS[id])) bad(where + ': rare items are built from scrap, not sold');
  }
  for (const [id, b] of Object.entries(SCRAP_BUILDS)) if (!ITEMS[id]?.rare || !(b.scrap > 0 && b.credits > 0)) bad('scrap build ' + id);
  for (const risk of Object.keys(CONTRACT_RISKS)) if (!(SCRAP_PICKS[risk] > 0)) bad('no salvage picks for risk ' + risk);

  for (const [key, up] of Object.entries(UPGRADES)) {
    if (up.cost.length !== MAX_UPGRADE_LEVEL) bad('upgrade ' + key + ': needs ' + MAX_UPGRADE_LEVEL + ' costs');
    positive('upgrade ' + key, up, 'power', 'perLevel');
  }
  for (const [key, g] of Object.entries(GRAPHICS)) if (!(g.maxRatio >= 1) || !(g.density > 0)) bad('graphics ' + key + ': needs maxRatio >= 1 and density > 0');
  for (const [key, d] of Object.entries(DIFFICULTY)) positive('difficulty ' + key, d, 'playerTakes', 'enemyTakes');
  const groundIds = new Set();
  for (const layer of GROUND_LAYERS) {
    const where = 'ground layer ' + (layer.id || '?');
    if (!layer.id) bad('ground layer: needs an id');
    else if (groundIds.has(layer.id)) bad(where + ': duplicate id');
    groundIds.add(layer.id);
    if (layer.tile) {
      if (!GROUND_TILES[layer.tile]) bad(where + ': unknown tile ' + layer.tile);
      positive(where, layer, 'scale');
    } else if (!layer.color) bad(where + ': needs a tile or a color');
    if (!(layer.strength > 0 && layer.strength <= 1)) bad(where + ': strength must be in (0, 1]');
    if (!layer.on || !Object.keys(layer.on).length) bad(where + ': needs on weights');
  }

  [...MISSIONS, TOUR].forEach((m, i) => {
    const where = 'mission ' + (i + 1) + ' ' + m.name;
    if (!m.name || !m.briefing) bad(where + ': needs name and briefing');
    if (!(m.reward >= 0)) bad(where + ': reward');
    if (m.start.length !== ROSTER.length) bad(where + ': needs ' + ROSTER.length + ' start tiles');
    m.start.forEach(t => { if (!tileOk(t)) bad(where + ': start tile off map ' + t); });
    for (const [type, x, y] of m.spawns) {
      if (!UNIT_TYPES[type]) bad(where + ': unknown spawn type ' + type);
      if (!tileOk([x, y])) bad(where + ': spawn off map ' + type + ' ' + x + ',' + y);
      const fit = m.spawns.find(s => s[0] === type && s[1] === x && s[2] === y)?.[4];
      if (fit) for (const item of Object.values(fit)) if (!ITEMS[item]) bad(where + ': unknown fit item ' + item);
    }
    if (!m.objectives.some(o => o.primary)) bad(where + ': no primary objective');
    for (const o of m.objectives) {
      const kind = OBJECTIVE_TYPES[o.type], label = where + ' objective ' + (o.text || o.type);
      if (!kind) { bad(label + ': unknown type ' + o.type); continue; }
      for (const f of kind.fields ?? []) if (o[f] === undefined) bad(label + ': missing ' + f);
      if (!o.text) bad(label + ': no text');
      if (!o.primary && !(o.reward > 0)) bad(label + ': side objective needs a reward');
      if (o.type === 'destroy' && !m.spawns.some(s => s[3] === o.tag)) bad(label + ': no spawn tagged ' + o.tag);
      if (o.type === 'destroyAll' && !m.spawns.some(s => s[0] === o.unitType)) bad(label + ': no ' + o.unitType + ' spawned');
      if (o.type === 'reach' && !tileOk(o.at)) bad(label + ': off map');
      if (o.type === 'lesson' && !LESSONS[o.lesson]) bad(label + ': unknown lesson ' + o.lesson);
      for (const [type, x, y] of o.spawns ?? []) if (!UNIT_TYPES[type] || !tileOk([x, y])) bad(label + ': bad spawn ' + type + ' ' + x + ',' + y);
    }
  });
  if (typeof FACTIONS !== 'object') bad('FACTIONS missing');
  else {
    const houses = Object.values(FACTIONS).filter(f => f.kind === 'house');
    if (houses.length !== 12) bad('need 12 Houses, got ' + houses.length);
    for (const [id, f] of Object.entries(FACTIONS)) {
      if (!f.kit?.length) bad('faction ' + id + ': kit');
      for (const type of f.kit ?? []) if (!UNIT_TYPES[type]) bad('faction ' + id + ': unknown kit ' + type);
    }
  }
  if (!Array.isArray(WORLDS) || WORLDS.length !== 18) bad('need 18 worlds');
  else for (const w of WORLDS) {
    if (!FACTIONS[w.holder]) bad('world ' + w.id + ': holder');
    if (!HOURS[w.conditions?.hour] || !AIRS[w.conditions?.air]) bad('world ' + w.id + ': conditions');
  }
  for (const [id, job] of Object.entries(CONTRACT_JOBS)) {
    if (!PROSE.job[id]) bad('job ' + id + ': no prose');
    if (!CONTRACT_JOBS[job.next] || job.next === id) bad('job ' + id + ': follow-up');
    for (const l of job.layouts) if (!LAYOUTS[l]) bad('job ' + id + ': unknown layout ' + l);
  }
  for (const [id, b] of Object.entries(BIOMES)) for (const l of b.layouts) if (!LAYOUTS[l]) bad('biome ' + id + ': unknown layout ' + l);
  for (const w of WORLDS) if (!BIOMES[WORLD_BIOMES[w.id]]) bad('world ' + w.id + ': biome');
  for (const id of Object.keys(FACTIONS)) {
    if (!HIRE_JOBS[id]) bad('faction ' + id + ': no jobs');
    for (const j of HIRE_JOBS[id] ?? []) if (!CONTRACT_JOBS[j]) bad('faction ' + id + ': unknown job ' + j);
    for (const t of FACTION_ROSTERS[id] ?? []) if (!UNIT_TYPES[t]) bad('faction ' + id + ': unknown roster ' + t);
  }
  for (const [id, m] of Object.entries(CONTRACT_MODS)) if (!m.name || !m.text || !(m.pay > 0) || !m.apply) bad('modifier ' + id);
  if (typeof SHIPS !== 'object' || !SHIPS.skiff) bad('SHIPS.skiff missing');
  else for (const [id, ship] of Object.entries(SHIPS)) {
    if (!ship.name || !(ship.hull > 0) || !ship.mounts) bad('ship ' + id + ': name, hull, mounts');
    if (!ship.silhouette) bad('ship ' + id + ': silhouette');
    else if (Object.values(SHIPS).some(o => o !== ship && o.silhouette === ship.silhouette)) bad('ship ' + id + ': silhouette repeats');
    else if ((ship.silhouette.match(/<(path|polygon|polyline|rect|circle|ellipse|line)\\b/g) || []).length < 10) bad('ship ' + id + ': silhouette too primitive');
    for (const [mount, spec] of Object.entries(ship.mounts || {})) {
      if (!SHIP_ITEMS[spec.stock]) bad('ship ' + id + ' mount ' + mount + ': unknown stock');
      else if (SHIP_ITEMS[spec.stock].role !== spec.accepts) bad('ship ' + id + ' mount ' + mount + ': stock role');
    }
  }
  if (typeof SHIP_ITEMS !== 'object') bad('SHIP_ITEMS missing');
  else for (const [id, item] of Object.entries(SHIP_ITEMS)) {
    if (!item.name || !item.role) bad('ship item ' + id + ': name and role');
  }

  problems;
}`;

test('all content tables are consistent', () => {
  const problems = loadGame().run(VALIDATE);
  assert.deepEqual(Array.from(problems), []);
});

test('every faction id has a portrait file', () => {
  const ids = JSON.parse(loadGame().run('JSON.stringify(Object.keys(FACTIONS))'));
  const missing = ids.filter(id => !fs.existsSync(path.join(root, 'assets/portraits', id + '.png')));
  assert.deepEqual(missing, []);
  for (let i = 0; i < 12; i++) assert.ok(fs.existsSync(path.join(root, 'assets/portraits', 'crew-' + i + '.png')));
  const missingScenes = ids.filter(id => !fs.existsSync(path.join(root, 'assets/scenes', id + '.png')));
  assert.deepEqual(missingScenes, []);
});

test('turrets reach past the Lancer, so it cannot pick them off unharmed', () => {
  const g = loadGame();
  assert.ok(g.run('UNIT_TYPES.turret.range') >= g.run('UNIT_TYPES.lancer.range'),
    `turret ${g.run('UNIT_TYPES.turret.range')} vs lancer ${g.run('UNIT_TYPES.lancer.range')}`);
  assert.equal(g.run('ITEMS.turretMg.range'), g.run('UNIT_TYPES.turret.range'));
});

test('the validator catches broken content', () => {
  const broken = loadGame({
    patch: {
      'js/missions.js': src => src + `
        MISSIONS.push({ name: 'Broken', briefing: 'x', reward: 1, map: { seed: 1, roads: [], clearings: [] },
          start: [[1, 1], [2, 2], [3, 3]],
          spawns: [['ghost', 5, 5], ['raider', 99, 5]],
          objectives: [
            { type: 'destroy', tag: 'nothing', reward: 5, text: 'Destroy nothing' },
            { type: 'warp', text: 'Warp out' },
            { type: 'time', reward: 5, text: 'Be fast' },
          ] });`,
      'js/config.js': src => src.replace("barrel:  { kind: 'structure', maxHp: 30,", "barrel:  { kind: 'structure', maxHp: 0,")
        .replace("relay:   { kind: 'structure',", "relay:   { gear: { droneBay: { kind: 'kite', ammo: 1 } }, kind: 'structure',"),
      'js/bodies.js': src => src.replace("gunL: gunMount('armL', 0, 'S', 'hareMg')", "gunL: gunMount('armQ', 0, 'S', 'hareMg')")
        .replace("rifle: gunMount('armL', 0, 'M', 'lancerLaser')", "rifle: gunMount('armL', 7, 'M', 'lancerLaser')")
        .replace("gun: gunMount('torso', 0, 'S', 'raiderMg')", "gun: gunMount('torso', 0, 'S', 'raiderMg')")
        .replace("box: [0.32, 0.22, 0.22] }, armR", "box: [0.32, 0.9, 0.22] }, armR"),
      'js/items.js': src => src.replace("raiderMg:      { name: 'Raider machine gun', role: 'weapon', kind: 'mg', size: 'S', hp: 0.12, heat: 22,",
        "raiderMg:      { name: 'Raider machine gun', role: 'weapon', kind: 'mg', size: 'S', hp: 0.12, heat: 90,"),
      'js/ground.js': src => src.replace("{ id: 'gravel', tile: 'gravel'", "{ id: 'gravel', tile: 'pebbles'"),
    },
  });
  const problems = Array.from(broken.run(VALIDATE)).join('\n');
  for (const expected of ['needs 4 start tiles', 'unknown spawn type ghost', 'spawn off map raider', 'no primary objective',
    'no spawn tagged nothing', 'unknown type warp', 'missing limit', 'unit barrel: maxHp must be > 0',
    'body hare module gunL: unknown part armQ', 'body lancer module rifle: no RIGS muzzle 7',
    'body raider module gun: heat per shot must be > 0 and below the hold threshold',
    'ground layer gravel: unknown tile pebbles', 'unit relay gear droneBay: needs a drone kind and ammo', 'body mortar part armL: box sticks out of the hit cylinder'])
    assert.ok(problems.includes(expected), `missed "${expected}" in:\n${problems}`);
});
