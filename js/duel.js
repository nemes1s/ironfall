// Duel: two lances from opposite corners, no one else. A browser that ran this battle could show its
// player everything in it, so none does: the server's referee (server/referee.js) runs the only copy
// and tells each side what that side can see (duelView). The browser's half is duel-client.js.
// Everything a side may learn passes through this file. Design: docs/MULTIPLAYER.md, Duel.

const DUEL = {
  start: [[5, 42], [7, 43], [4, 40], [8, 41]], // tiles of side 0, in ROSTER order; side 1 has them turned round
  roads: [[57, 6, 32, 24], [57, 6, 10, 8], [10, 8, 8, 24], [57, 6, 55, 23]], // top half; the rest is its mirror image
  barrels: 10, clear: 12, // how many, and how many tiles from a start the nearest may stand
  reveal: 480, // s until every mech is a contact to the other side, so nobody can hide for ever
  limit: 720,  // s until the stronger lance wins
  away: 60,    // s a side may be disconnected
  epilogue: 2, // s the battle runs on once decided
  sweep: 3, square: 8, // what radar finds in the fog stands for so many s, in squares of so many tiles: the map's own grid
};
const TEAMS = [PLAYER, ENEMY];

// The referee's: whose turn it is to think, what side 1 has seen, the barrels each side believes in,
// what to tell each side next, and how it ends. Null everywhere else, the players' browsers included.
let duel = null;
let duelGround = null; // the mission: public, both browsers build it from the same seed

// ---- The ground ---------------------------------------------------------------------------

const turned = ([x, y]) => [MAP_W - 1 - x, MAP_H - 1 - y];

function duelMission(seed) {
  const rand = seededRandom(seed), of = table => pick(Object.keys(table), rand());
  return {
    name: 'Duel', conditions: { hour: of(HOURS), air: of(AIRS) }, start: DUEL.start, spawns: [],
    map: { seed, biome: BIOMES[of(BIOMES)], roads: DUEL.roads, clearings: [[...turned(DUEL.start[0]), 5]], mirror: true },
    objectives: [{ type: 'duel', text: 'Destroy the enemy lance', primary: true, deadline: DUEL.limit }],
  };
}

// Beside the roads, in mirrored pairs. Part of the ground, so their first places are no secret.
function placeBarrels(seed) {
  const rand = seededRandom(seed + 1), spots = [];
  const near = (tx, ty, r, open) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (inBounds(tx + x, ty + y) && open(terrain[tileIndex(tx + x, ty + y)])) return true; return false; };
  for (let ty = 0; ty < MAP_H / 2 - 1; ty++) for (let tx = 1; tx < MAP_W - 1; tx++)
    if (terrain[tileIndex(tx, ty)] === TERRAIN.GROUND && near(tx, ty, 2, t => t === TERRAIN.ROAD) && !near(tx, ty, 1, t => t === TERRAIN.ROAD)
      && [DUEL.start[0], turned(DUEL.start[0])].every(([x, y]) => Math.hypot(x - tx, y - ty) >= DUEL.clear)) spots.push([tx, ty]);
  for (let n = 0; n < DUEL.barrels / 2 && spots.length; n++) {
    const [spot] = spots.splice(Math.floor(rand() * spots.length), 1);
    for (const [tx, ty] of [spot, turned(spot)]) spawnUnit('barrel', NEUTRAL, [(tx + 0.5) * TILE, (ty + 0.5) * TILE], { heading: 0 });
  }
}

function startDuel(seed) {
  mode = 'duel';
  campaign = newCampaign(); // stock mechs
  battleDifficulty = 'normal';
  duelGround = duelMission(seed);
  duel = null;
  startMission(duelGround, upgradedStats);
  const tiles = MAP_W * MAP_H, both = make => TEAMS.map(make);
  duel = { side: PLAYER, rows: [], foeFog: { visible: new Uint8Array(tiles), explored: new Uint8Array(tiles) }, barrels: both(() => new Map()),
    here: [false, false], away: [0, 0], stuck: [0, 0], quit: [false, false], over: null,
    hints: both(() => NO_HINTS), fx: both(() => []), noted: new WeakSet(), ended: [], names: both(() => new WeakMap()), count: [0, 0], sent: [{}, {}] };
  for (const u of lanceOf(PLAYER)) {
    const twin = spawnUnit(u.type, ENEMY, [WORLD_W - u.x, WORLD_H - u.y], { slot: u.slot, stats: upgradedStats(u.type), heading: u.heading + PI });
    twin.cooldown = u.cooldown;
  }
  placeBarrels(seed);
  for (const u of units) if (u.team === NEUTRAL) for (const side of TEAMS) duel.barrels[side].set(u.id, { ...u });
  duelSenses(true);
  phase = 'play';
}

// ---- What a side knows ----------------------------------------------------------------------

const fogOf = team => (duel && team === ENEMY ? duel.foeFog : { visible, explored });
const inView = (team, at) => fogOf(team).visible[tileIndexOf(at)] === 1;

// A row of tiles as text, so that only rows that changed are sent: 2 seen now, 1 seen before, 0 never.
function fogRows(fog) {
  const rows = {};
  for (let y = 0; y < MAP_H; y++) {
    rows[y] = '';
    for (let i = y * MAP_W; i < (y + 1) * MAP_W; i++) rows[y] += fog.visible[i] ? 2 : fog.explored[i];
  }
  return rows;
}

// Radar, and hearing another's radar, reach past sight. A side is told which squares of the map hold
// something out of its sight: not where in them, what, or how many. The moment it finds something it
// says so, and then nothing newer for DUEL.sweep seconds.
const NO_HINTS = { at: 0, squares: [] };
const squareOf = u => Math.floor(u.y / TILE / DUEL.square) * (MAP_W / DUEL.square) + Math.floor(u.x / TILE / DUEL.square);
function duelSweep(team) {
  const last = duel.hints[team];
  if (last.squares.length && missionTime - last.at < DUEL.sweep) return last;
  const observers = [...lanceOf(team), ...drones.filter(d => d.team === team)];
  const found = lanceOf(otherSide(team)).filter(u => !inView(team, u) && readSignal(observers, u, ['radar', 'esm']).score >= DETECT.contact);
  return found.length ? { at: missionTime, squares: [...new Set(found.map(squareOf))].sort((a, b) => a - b) } : NO_HINTS;
}

function duelSenses(instant = false) {
  for (const team of TEAMS) {
    lookAround(team, fogOf(team));
    duel.rows[team] = fogRows(fogOf(team));
    updateSenses(team, instant);
    if (missionTime > DUEL.reveal) for (const u of lanceOf(otherSide(team))) reveal(team, u);
    for (const b of [...duel.barrels[team].values()]) if (inView(team, b)) { // seen now: as it is; else as it was
      const real = liveUnit(b.id);
      if (real) b.hp = real.hp; else duel.barrels[team].delete(b.id);
    }
  }
  duel.hints = TEAMS.map(duelSweep);
}

// Routes go round the barrels the thinking side believes in, or a detour that is no longer made
// would tell it about one that blew up in the fog.
const duelObstacles = () => [...duel.barrels[duel.side].values()];

// What `team` may name as a target: a mech it has made out, a barrel it has found. A page can send any id.
function duelKnows(team, id) {
  const barrel = duel.barrels[team].get(id), foe = liveUnit(id);
  if (barrel) return fogOf(team).explored[tileIndexOf(barrel)] ? barrel : null;
  return foe && foe.team !== NEUTRAL && trackOf(team, foe)?.level >= 2 ? foe : null;
}

// What `u` goes by when told to attack: its target while seen, else (`lost`) where it was last known.
function duelTarget(u) {
  const foe = liveUnit(u.targetId), barrel = duel.barrels[u.team].get(u.targetId), t = tracks[u.team].get(u.targetId);
  if (barrel) return !inView(u.team, barrel) ? { ...barrel, lost: true } : foe;
  if (!foe || foe.team === NEUTRAL) return null;
  return canSee(u.team, foe) ? foe : t ? { x: t.x, y: t.y, stats: foe.stats, lost: true } : null;
}

// ---- What a side is told ----------------------------------------------------------------------
// Rule: nothing goes in that the game would not draw for that side. Whole objects never do: each
// kind of thing lists its fields. Side 1 is told it is side 0, as every browser takes itself to be.

// A thing's name to one side, and since when that side has had it in view. Counting for each side
// apart: a shared count would give away how much goes on in the fog.
function nameFor(team, thing) {
  let name = duel.names[team].get(thing);
  if (!name) duel.names[team].set(thing, name = { id: ++duel.count[team], since: missionTime });
  return name;
}

const pickFields = (o, names) => Object.fromEntries(names.map(n => [n, o[n]]));
const DRAWN = ['id', 'type', 'x', 'y', 'z', 'hp', 'heading', 'torso', 'moveBlend', 'hitFlash', 'recoil', 'silent'];
const COMMANDED = ['slot', 'order', 'path', 'targetId', 'aimId', 'aimedAt', 'heatOverride', 'cmHold', 'ultAt', 'plantedUntil', 'barrage', 'lock'];
const gaitOnly = u => u.gaitPhase % (2 * PI); // the whole count says how far it has walked

const evenHeat = nodes => mapValues(nodes, n => ({ ...n, heat: Math.round(n.heat) })); // or every tick is news
const ownView = u => ({ ...pickFields(u, DRAWN), ...pickFields(u, COMMANDED), team: PLAYER, gaitPhase: gaitOnly(u),
  threat: threatened(u) ? lockProgress(u, otherSide(u.team)) : 0, body: { parts: evenHeat(u.body.parts), modules: evenHeat(u.body.modules) } });

function foeView(u, team) {
  const at = liveUnit(u.aimId), aims = at?.team === team && pickFields(u, ['aimId', 'aimedAt']); // whom else it aims at is its own affair
  return { ...pickFields(u, DRAWN), ...aims, team: ENEMY, gaitPhase: gaitOnly(u), body: { parts: mapValues(u.body.parts, p => ({ state: p.state, heat: Math.round(p.heat) })) } };
}

// Where a round is and where it is heading. Not where from, unless its shooter is seen.
function shotView(s, team, end) {
  const mine = s.team === team, by = liveUnit(s.sourceId), traced = mine || (!!by && canSee(team, by)), name = nameFor(team, s);
  const t = shotProgress(s), flown = Math.hypot(s.x - s.muzzle[0], s.y - s.muzzle[1]);
  return { id: name.id, team: mine ? PLAYER : ENEMY, weapon: s.weapon, x: s.x, y: s.y, z: shotZ(s) + (s.weapon === 'mortar' ? Math.sin(t * PI) * 80 : 0),
    dx: (s.targetX - s.muzzle[0]) / (s.length || 1), dy: (s.targetY - s.muzzle[1]) / (s.length || 1), v: s.speed,
    since: traced ? s.born : name.since, flown: traced ? Math.min(flown, 100) : 100, end };
}

function missileView(m, team, end) {
  const mine = m.team === team, name = nameFor(team, m), at = homingOn(m), prey = m.guidance && (mine || liveUnit(at)?.team === team) ? at : undefined;
  return { id: name.id, team: mine ? PLAYER : ENEMY, ...pickFields(m, ['weapon', 'x', 'y', 'z', 'vx', 'vy', 'vz']), lane: Math.round(m.delay / SALVO_GAP), since: name.since, prey, end };
}

const cloudShows = (team, c) => inView(team, c) || (c.kind === 'smoke' && [0, 1, 2, 3, 4, 5, 6, 7].some(i =>
  inView(team, { x: c.x + Math.cos(i * PI / 4) * COUNTERMEASURES.smoke.radius, y: c.y + Math.sin(i * PI / 4) * COUNTERMEASURES.smoke.radius })));

const byId = list => Object.fromEntries(list.map(o => [o.id, o]));

function duelView(team) {
  const fog = fogOf(team), foe = otherSide(team);
  const shown = m => m.team === team || inView(team, m), flying = (now, view) => byId([...now.map(s => [s]), ...duel.ended.filter(([s]) => 'muzzle' in s === (view === shotView))]
    .filter(([s]) => !(s.wait > 0) && shown(s)).map(([s, end]) => view(s, team, end)));
  return {
    time: missionTime, fog: duel.rows[team], foes: lanceOf(foe).length,
    units: byId([...lanceOf(team).map(ownView), ...lanceOf(foe).filter(u => canSee(team, u)).map(u => foeView(u, team)),
      ...[...duel.barrels[team].values()].filter(b => fog.explored[tileIndexOf(b)]).map(b => ({ ...pickFields(b, ['id', 'type', 'x', 'y', 'hp', 'heading', 'torso']), team: NEUTRAL }))]),
    shots: flying(shots, shotView), missiles: flying(missiles, missileView),
    clouds: byId(clouds.filter(c => cloudShows(team, c)).map(c => ({ ...pickFields(c, ['kind', 'x', 'y', 'z', 'age']), id: nameFor(team, c).id }))),
    drones: byId(drones.filter(shown).map(d => ({ ...pickFields(d, ['x', 'y', 'z']), id: nameFor(team, d).id, team: d.team === team ? PLAYER : ENEMY, kind: d.team === team ? d.kind : undefined }))),
    hints: duel.hints[team],
    contacts: contacts(team).map(c => pickFields(c, ['x', 'y', 'err', 'age'])).sort((a, b) => a.x - b.x || a.y - b.y), // their order in the table would tell them apart
  };
}

// ---- Effects ------------------------------------------------------------------------------------
// The simulation calls these as things happen. The referee draws nothing: it notes each one down for
// the sides that can see the spot, as [time, name, ...arguments] for DUEL_FX in duel-client.js.
const tell = (team, name, ...args) => duel?.fx[team].push([missionTime, name, ...args]);

const FOE_COLORS = { '#4f86ff': '#ff4a3c', '#d6e4ff': '#ff8a7a' }; // beams and their burns are drawn in the shooter's colour
const colorFor = (team, color) => team === PLAYER ? color : FOE_COLORS[color] ?? Object.keys(FOE_COLORS).find(c => FOE_COLORS[c] === color) ?? color;

function beReferee() {
  eventListeners.clear();
  buildCards = centerCameraOn = paintGround = paintFog = addParticle = updateParticles = knockTrees = updateTrees = footDust = () => {}; // looks
  const at = ([x, y], name, ...args) => { for (const team of TEAMS) if (duel && inView(team, { x, y })) tell(team, name, ...args); };
  const from = (u, name, args) => { for (const team of TEAMS) if (duel && canSee(team, u)) tell(team, name, ...args(team)); };
  explosion = (x, y, ...rest) => at([x, y], 'explosion', x, y, ...rest);
  sparks = (x, y, ...rest) => at([x, y], 'sparks', x, y, ...rest);
  markWreck = (x, y, size) => at([x, y], 'markWreck', x, y, size);
  launchPuff = spot => at(spot, 'launchPuff', spot);
  backblast = (spot, dir) => at(spot, 'backblast', spot, dir);
  impactEffects = (spot, weapon, color, unit) => { for (const team of TEAMS) if (duel && inView(team, { x: spot[0], y: spot[1] })) tell(team, 'impact', spot, weapon, colorFor(team, color), unit && canSee(team, unit) ? unit.id : undefined); };
  muzzleEffects = (u, stats, muzzle) => from(u, 'muzzle', team => [u.id, u.team === team ? PLAYER : ENEMY, u.torso, stats.weapon, muzzle]);
  for (const name of ['laser', 'rocket', 'power', 'countermeasure']) SOUNDS[name] = (u, kind) => from(u, 'sound', () => [name, u.x, u.y, kind]);
  SOUNDS.alarm = () => {};
  // A falling shell is heard, but not where exactly it will land. Whose it is: the last one fired.
  SOUNDS.whistle = ({ x, y }, time) => { for (const team of TEAMS) if (duel && (shots.at(-1).team === team || inView(team, { x, y }))) tell(team, 'sound', 'whistle', ...[x, y].map(v => Math.round(v / 128) * 128), time); };
  on('countermeasure', ({ unit, kind }) => from(unit, 'call', () => [unit.id, kind]));
  on('ultimate', ({ unit }) => from(unit, 'call', () => [unit.id, unit.type]));
}

// The stretches of a beam that `team` can see.
function beamInView(team, { from, to }) {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 8)), runs = [];
  let start = null;
  for (let i = 0; i <= steps; i++) {
    const spot = lerp3(from, to, i / steps), seen = inView(team, { x: spot[0], y: spot[1] });
    if (seen) start ??= spot;
    if (start && (!seen || i === steps)) { runs.push([start, spot]); start = null; }
  }
  return runs;
}

// Beams and torn-off parts are lists, not calls: each is told once, when first found there.
function noteNew() {
  const fresh = [...beams, ...debris].filter(o => !duel.noted.has(o));
  for (const o of fresh) for (const team of TEAMS) {
    if (o.life) for (const [from, to] of o.team === team ? [[o.from, o.to]] : beamInView(team, o)) tell(team, 'beam', from, to, o.life, colorFor(team, o.color));
    else if (inView(team, o)) tell(team, 'debris', { ...o, team: o.team === team ? PLAYER : ENEMY }); // from where it broke off a browser works out the rest
  }
  for (const o of fresh) duel.noted.add(o);
}

// ---- Running it ---------------------------------------------------------------------------------

function duelTick(dt) {
  const flying = [...shots, ...missiles];
  noteNew(); // what the orders did
  update(dt);
  noteNew();
  const still = new Set([...shots, ...missiles]);
  for (const s of flying) if (!still.has(s)) duel.ended.push([s, missionTime]); // shown up to here
  judgeDuel(dt);
}

function judgeDuel(dt) {
  if (duel.over) return;
  const beaten = TEAMS.map(side => {
    const lance = lanceOf(side);
    duel.away[side] = duel.here[side] ? 0 : duel.away[side] + dt;
    duel.stuck[side] = cannotFight(lance) ? duel.stuck[side] + dt : 0;
    return !lance.length ? 'destroyed' : duel.quit[side] ? 'left' : duel.away[side] > DUEL.away ? 'away' : duel.stuck[side] > STRANDED_GRACE ? 'crippled' : null;
  });
  if (beaten[0] || beaten[1]) endDuel(beaten[0] && beaten[1] ? -1 : beaten[0] ? 1 : 0, beaten[0] ?? beaten[1]);
  else if (missionTime >= DUEL.limit) { // more mechs, else more health
    const [a, b] = TEAMS.map(side => lanceOf(side).reduce((sum, u) => sum + 100 + u.hp / statsOf(u).maxHp, 0));
    endDuel(Math.abs(a - b) < 0.01 ? -1 : a > b ? 0 : 1, 'time');
  }
}
const endDuel = (winner, reason) => { duel.over = { winner, reason, at: missionTime + DUEL.epilogue }; };
const duelDone = () => !!duel.over && missionTime >= duel.over.at;

// Messages for the browser of `side`: news since the last one, or all of it (`whole`) for a page that has nothing yet.
const rounded = (key, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v === null ? undefined : v);
const tidyView = view => JSON.parse(JSON.stringify(view, rounded));
function duelReport(side, whole = false) {
  const view = tidyView(duelView(side)), v = diffTree(whole ? {} : duel.sent[side], view) ?? {}, fx = duel.fx[side];
  duel.sent[side] = view;
  duel.fx[side] = [];
  return JSON.stringify({ t: 'view', v, fx: fx.length ? tidyView(fx) : undefined });
}
const reportsDone = () => { duel.ended = []; }; // once both have been told
function duelResult(side) {
  const { winner, reason } = duel.over;
  return JSON.stringify({ t: 'over', result: winner < 0 ? 'draw' : winner === side ? 'won' : 'lost', reason, mine: lanceOf(side).length, theirs: lanceOf(otherSide(side)).length, time: Math.round(missionTime) });
}

// ---- Differences ----------------------------------------------------------------------------------

const isTree = v => !!v && typeof v === 'object' && !Array.isArray(v);

// What turns tree `a` into `b`: the branches that differ, null for one that is gone. Null if nothing.
function diffTree(a, b) {
  const out = {};
  for (const k of Object.keys(a)) if (!(k in b)) out[k] = null;
  for (const k of Object.keys(b)) {
    if (isTree(a[k]) && isTree(b[k])) { const d = diffTree(a[k], b[k]); if (d) out[k] = d; }
    else if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k];
  }
  return Object.keys(out).length ? out : null;
}

// `a` with `diff` in it, as a new tree.
function mergeTree(a, diff) {
  const out = { ...a };
  for (const [k, v] of Object.entries(diff)) if (v === null) delete out[k]; else out[k] = isTree(v) && isTree(a[k]) ? mergeTree(a[k], v) : v;
  return out;
}
