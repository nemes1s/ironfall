// Game state and simulation: units, fog of war, combat, AI and movement.

let units = [];
let shots = [];       // projectiles in flight
let beams = [];       // laser beams, drawn for a moment
let crates = [];      // repair crates on the ground
let pings = [];       // order markers on the ground
let selected = new Set(); // ids of selected player units
let nextId = 1, kills = 0, missionTime = 0;
let bounty = 0;       // credits earned from kills this mission, banked on a win
let objectives = [];  // the current mission's objectives, each with a live `status`
let winCountdown = -1; // seconds until the win screen once primaries are done
const STRANDED_GRACE = 6; // seconds the lance can't walk or shoot before the mission is lost
let strandedTimer = STRANDED_GRACE;
let phase = 'brief';  // brief | lab | play | paused | over
let explored, visible; // per tile: ever seen / seen right now
let fogTimer = 0;

// Player units carry upgraded copies of their stats; everyone else shares UNIT_TYPES.
const statsOf = u => u.stats;
// Units destroyed this frame stay in `units` until the end of the tick; these skip them.
const liveUnit = id => units.find(u => u.id === id && u.hp > 0);
const lanceOf = team => units.filter(u => u.team === team && u.hp > 0);
const playerUnits = () => lanceOf(PLAYER);

function spawnUnit(type, team, [x, y], { slot = -1, tag = null, stats = UNIT_TYPES[type], heading = random() * 2 * PI, fit, lanceId } = {}) {
  const unit = {
    id: nextId++, type, team, slot, tag, stats, x, y, hp: stats.maxHp, lanceId: lanceId ?? (team === PLAYER ? type : undefined),
    heading, torso: heading,       // legs and torso turn separately
    gaitPhase: 0, moveBlend: 0,    // walk cycle and 0..1 how much it is walking
    path: [], order: null, targetId: -1,
    cooldown: random(), repathTimer: 0,
    homeX: x, homeY: y, wanderTimer: random() * 3, // enemy patrol area
    recoil: [0, 0], gunIndex: 0, hitFlash: 0,
    body: stats.kind === 'mech' ? buildBody(type, stats, team === PLAYER ? spawnFit(lanceId ?? type) : fit) : null,
    armor: stats.kind !== 'mech' && stats.armor ? { ...stats.armor } : null, // mechs carry armor per part
    z: 0,
  };
  units.push(unit);
  applyFitStats(unit);
  if (typeof refillJets === 'function') refillJets(unit);
  return unit;
}

function applyFitStats(u) {
  if (!u.body) return;
  const sensor = moduleOf(u, 'sensor');
  const act = modulesWith(u, 'actuator').map(id => moduleOf(u, id)).find(m => m?.speed);
  const next = { ...u.stats };
  if (sensor?.sensors) next.sensors = sensor.sensors;
  if (sensor?.sight) next.sight = (next.sight ?? next.aggro ?? 0) * sensor.sight;
  if (act?.speed) next.speed = next.speed * act.speed;
  const gun = swappedGun(u);
  if (gun) {
    const { heat, ...spec } = gun;
    Object.assign(next, spec, { gunMul: { damage: gunScale(u, 'damage'), range: gunScale(u, 'range') } });
  }
  u.stats = next;
}

// Sets up a fresh battle for `mission`. `statsFor(type)` gives each player mech's upgraded stats.
function startMission(mission, statsFor) {
  generateMap(mission.map);
  paintGround(mission.map.seed);
  units = []; shots = []; missiles = []; clouds = []; drones = []; beams = []; particles = []; crates = []; pings = []; debris = [];
  nextId = 1; kills = 0; missionTime = 0; bounty = 0; winCountdown = -1; strandedTimer = STRANDED_GRACE;
  fogTimer = 0; // or the last battle would shift this one
  explored = new Uint8Array(MAP_W * MAP_H);
  visible = new Uint8Array(MAP_W * MAP_H);
  tracks = [new Map(), new Map()];

  // Face the lance toward the middle of the map.
  const [sx, sy] = mission.start[0];
  const facing = Math.atan2(MAP_H / 2 - sy, MAP_W / 2 - sx);
  (mission.lance ?? lanceIds()).forEach((id, i) => {
    const tile = mission.start[i] ?? mission.start[0];
    spawnUnit(mechType(id), PLAYER, spawnPoint(...tile), { slot: i, lanceId: id, stats: statsFor(id), heading: facing });
  });
  objectives = []; // the last battle's director must not touch these spawns
  for (const row of mission.spawns) {
    const u = spawnFoe(row, mission.field);
    // Two-mech Contract Run cannot chew a campaign 1000 hp bunker; scale with the lance.
    if (u.type === 'bunker' && typeof contractLance === 'function') {
      const n = contractLance();
      if (n < 4) {
        u.stats = { ...u.stats, maxHp: Math.round(UNIT_TYPES.bunker.maxHp * n / 4) };
        u.hp = u.stats.maxHp;
      }
    }
  }

  objectives = mission.objectives.map(o => ({ ...o, status: 'open', total: countLeft(o) }));
  startDirector(mission);
  selected = new Set(myUnits().map(u => u.id));
  updateFog();
  updateSenses(PLAYER, true);
  updateSenses(ENEMY, true);
  applyLanceCondition();
  buildCards();
  centerCameraOn([...selected]);
  emit('missionStart', { mission });
}

// ---- Fog of war ------------------------------------------------------------
// One pixel per tile; the renderer stretches it over the map, which blurs the edges.
const fogCanvas = document.createElement('canvas');
fogCanvas.width = MAP_W;
fogCanvas.height = MAP_H;
const fogCtx = fogCanvas.getContext('2d');
const fogPixels = fogCtx.createImageData(MAP_W, MAP_H);

// Marks every tile `team` has in view now, in its own two maps.
function lookAround(team, { visible, explored }) {
  visible.fill(0);
  const eyes = [...lanceOf(team).map(u => [u, statsOf(u).sight * sightScale(u), false]),
    ...drones.filter(d => d.team === team && DRONES[d.kind].sight).map(d => [d, DRONES[d.kind].sight, true])];
  for (const [u, reach, aloft] of eyes) { // aloft: over the rocks, but not through smoke
    const r = reach / TILE, cx = u.x / TILE, cy = u.y / TILE;
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++)
        if (inBounds(x, y) && !visible[tileIndex(x, y)] && (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r
            && (aloft ? smokeStop([u.x, u.y], [(x + 0.5) * TILE, (y + 0.5) * TILE]) === 1 : sightThrough([u.x, u.y], [(x + 0.5) * TILE, (y + 0.5) * TILE]))) {
          visible[tileIndex(x, y)] = 1;
          explored[tileIndex(x, y)] = 1;
        }
  }
}

function updateFog() {
  lookAround(PLAYER, { visible, explored });
  paintFog();
}

function paintFog() {
  for (let i = 0; i < MAP_W * MAP_H; i++) {
    const p = i * 4;
    fogPixels.data[p] = 8; fogPixels.data[p + 1] = 10; fogPixels.data[p + 2] = 9;
    fogPixels.data[p + 3] = visible[i] ? 0 : explored[i] ? 125 : 238;
  }
  fogCtx.putImageData(fogPixels, 0, 0);
}

// ---- Combat ----------------------------------------------------------------

// Closest unit of `team` whose edge is within `range`, among those passing `accept`.
function nearestTarget(from, team, range, { accept = () => true } = {}) {
  let best = null, bestDist = Infinity;
  for (const o of units) {
    if (o.team !== team || o.hp <= 0) continue;
    const d = distance(from, o) - statsOf(o).size;
    if (d <= range && d < bestDist && accept(o)) { bestDist = d; best = o; }
  }
  return best;
}

// An enemy that spots or is shot by a player unit calls in idle friends nearby.
// Buildings do too. Friends too far away to give chase head toward the attacker anyway.
function alertSquad(enemy, target) {
  enemy.targetId = target.id;
  enemy.repathTimer = 0;
  const reach = datalinkReach(), known = trackOf(ENEMY, target) ?? target;
  for (const o of units)
    if (o.team === ENEMY && statsOf(o).kind !== 'structure' && o.targetId < 0 && distance(o, enemy) < reach) {
      if (distance(o, known) < statsOf(o).aggro * LEASH) o.targetId = target.id;
      else o.path = findPath(o.x, o.y, known.x, known.y);
      o.repathTimer = 0;
    }
}

// The most tempting player mech for an enemy: near, shooting at it, or nearly dead.
function bestTarget(enemy, range) {
  let best = null, bestScore = Infinity;
  for (const o of playerUnits()) {
    const d = distance(enemy, o);
    if (o.hp <= 0 || d > range || !canSee(ENEMY, o, enemy)) continue;
    let score = d - TARGET_BIAS.wounded * (1 - o.hp / statsOf(o).maxHp);
    if (o.id === enemy.targetId) score -= TARGET_BIAS.current;
    if (o.id === enemy.lastHitBy) score -= TARGET_BIAS.attacker;
    if (score < bestScore) { bestScore = score; best = o; }
  }
  return best;
}

// Twist the torso toward the target and fire once it lines up. Heavier units twist slower.
function aimAndFire(u, target, stats, dt) {
  u.aimId = target.id; // for the targeting lines (telegraph.js); no rule reads it
  u.aimedAt = missionTime;
  const angle = Math.atan2(target.y - u.y, target.x - u.x);
  const twistSpeed = stats.kind === 'structure' ? 3 : 70 / stats.size * (stats.twist || 1);
  u.torso = turnToward(u.torso, angle, dt * twistSpeed);
  const offAxis = Math.abs(turnToward(u.torso, angle, 9) - u.torso);
  if (offAxis >= 0.25) return;
  tryLaunch(u, target, dt); // pods reload on their own clock
  if (mixedGuns(u)) return fireMixed(u, target, stats, offAxis);
  if (u.cooldown > 0) return;
  // Never through a squadmate: hold fire, and step aside if standing still.
  const spread = WEAPONS[stats.weapon].spread, blocker = clearShot(u, target, spread);
  if (!blocker) return fire(u, target, stats, offAxis);
  const spot = stats.speed > 0 && !u.path.length && sidestep(u, target, blocker, spread);
  if (spot) { u.path = [spot]; u.dodgeSpot = spot; u.dodge = SIDESTEP_TIME; }
}

// Mixed fits: each identical-gun group has its own cooldown and only fires inside its range.
function fireMixed(u, target, stats, offAxis) {
  const d = distance(u, target) - statsOf(target).size;
  u.groupCd ??= {};
  u.groupIndex ??= {};
  let blocked = null, spread = 0;
  for (const g of weaponGroups(u)) {
    if (d > g.spec.range || (u.groupCd[g.key] ?? 0) > 0) continue;
    const ready = g.ids.filter(id => readyWeapons(u).includes(id));
    if (!ready.length) continue;
    spread = WEAPONS[g.spec.weapon].spread;
    blocked = clearShot(u, target, spread, g.spec.splash);
    if (blocked) break;
    const module = ready.find(id => moduleOf(u, id).muzzle > (u.groupIndex[g.key] ?? -1)) ?? ready[0];
    u.groupIndex[g.key] = moduleOf(u, module).muzzle;
    const fitted = g.ids.length, working = g.ids.filter(id => isWorking(u, id)).length;
    fire(u, target, { ...stats, ...g.spec }, offAxis, module, fitted / Math.max(1, working), g.key);
  }
  if (blocked) {
    const spot = stats.speed > 0 && !u.path.length && sidestep(u, target, blocked, spread);
    if (spot) { u.path = [spot]; u.dodgeSpot = spot; u.dodge = SIDESTEP_TIME; }
  }
}
// A mech stepping aside keeps that route for a moment even though its target is in range.
const dodging = u => u.dodge > 0;

// Guns take turns. A mech fires only working weapon modules; with fewer of them, each
// still cycles at the full reload, so the mech as a whole fires less often.
function fire(u, target, stats, offAxis = 0, only = null, slowOnly = 1, group = null) {
  let module = null, slow = 1;
  if (u.body) {
    const guns = only ? [only] : readyWeapons(u), fitted = only ? 1 : modulesWith(u, 'weapon').length, muzzleOf = id => moduleOf(u, id).muzzle;
    if (!guns.length) return;
    module = only ?? guns.find(id => muzzleOf(id) > u.gunIndex) ?? guns[0];
    u.gunIndex = muzzleOf(module);
    slow = only ? slowOnly : fitted / guns.length;
    addHeat(u, 'module', module, moduleOf(u, module).heat);
  } else u.gunIndex = (u.gunIndex + 1) % RIGS[u.type].muzzles.length;
  const wait = stats.reload * slow * (0.9 + random() * 0.2);
  if (group) { u.groupCd ??= {}; u.groupCd[group] = wait; }
  else u.cooldown = wait;
  u.recoil[u.gunIndex] = 1;
  const muzzle = gunPoint(u, u.gunIndex);
  const hitZ = stats.weapon === 'mortar' ? 4 : chestHeight(target);
  muzzleEffects(u, stats, muzzle);
  u.firedAt = missionTime; // muzzle flash and heat give it away
  emit('fire', { unit: u, target, module });
  // Past the hold line (override on) the gun may jam.
  if (module) {
    const over = u.body.modules[module].heat / HEAT.limit - HEAT.hold;
    if (over > 0 && random() < CRIT.jam.rate * over) {
      u.body.modules[module].jammed = CRIT.jam.time;
      flagCrit(u, 'jam', moduleOf(u, module).part, module);
    }
  }

  const spread = spreadOf(u, module, offAxis), aim = leadPoint(u, target, muzzle, hitZ, module);
  const aimDist = Math.hypot(aim[0] - muzzle[0], aim[1] - muzzle[1]);
  const shot = {
    x: muzzle[0], y: muzzle[1], startZ: muzzle[2], muzzle, speed: stats.projectileSpeed,
    damage: stats.damage, splash: stats.splash || 0, weapon: stats.weapon,
    team: u.team, sourceId: u.id, targetId: target.id, fromX: u.x, fromY: u.y, aimDist, range: stats.range, born: missionTime,
    pen: WEAPONS[stats.weapon].pen, passed: [], // units it has gone right through
  };
  if (stats.splash) { // a lobbed shell lands short, long or to the side; nothing stops it on the way
    const a = Math.atan2(aim[1] - muzzle[1], aim[0] - muzzle[0]) + tri() * spread, d = aimDist * (1 + tri() * spread);
    Object.assign(shot, { targetX: muzzle[0] + Math.cos(a) * d, targetY: muzzle[1] + Math.sin(a) * d, endZ: hitZ, length: d });
    shots.push(shot);
    SOUNDS.whistle({ x: shot.targetX, y: shot.targetY }, d / stats.projectileSpeed);
    return;
  }
  let end = flightEnd(muzzle, scatter(muzzle, aim, spread), stats.range * MISS_REACH);
  if (stats.weapon === 'laser') end = lerp3(muzzle, end, smokeStop(muzzle, end)); // smoke soaks up the beam
  Object.assign(shot, { targetX: end[0], targetY: end[1], endZ: end[2], length: Math.hypot(end[0] - muzzle[0], end[1] - muzzle[1]) });
  if (stats.weapon !== 'laser') { shots.push(shot); return; }
  // A laser arrives at once: the whole line is one sweep.
  const stop = flyThrough(shot, muzzle, end), to = stop?.at ?? end;
  beams.push({ team: u.team, from: muzzle, to: surfaceOf(stop?.unit, to), life: 0.25, color: u.team === PLAYER ? '#4f86ff' : '#ff4a3c' }); // ends where it is seen to burn
  resolveShot(shot, stop?.unit ?? null, to);
  impactEffects(to, 'laser', u.team === PLAYER ? '#d6e4ff' : '#ff8a7a', stop?.unit);
}

// Flies `s` along a → b, striking everything in the way that it goes right through.
// Returns where it stopped, { unit (null for rock), at }, or null if it is still flying.
function flyThrough(s, a, b) {
  for (;;) {
    const hit = sweepShot(a, b, s.sourceId, s.passed);
    if (!hit) return null;
    const unit = hit.unit, at = lerp3(a, b, hit.t);
    if (!unit) return { unit, at };
    const ray = { origin: s.muzzle, dir: vNormalize(vSub(at, s.muzzle)) }; // the line it flew
    const through = damage(unit, s.damage, liveUnit(s.sourceId), { types: WEAPON_DAMAGE[s.weapon], from: { x: s.fromX, y: s.fromY }, ray, pen: s.pen, round: s });
    if (!through) return { unit, at };
    s.damage = through.amount;
    s.pen = through.pen;
    s.passed.push(unit.id);
  }
}

// A round is done: it stopped in `unit` (or elsewhere) at `at`. Every round fired ends here once.
function resolveShot(s, unit, at) {
  emit('impact', { shot: s, unit, at });
}

// `types` splits the damage between DAMAGE_TYPES; `from` is where it came from (sets the side hit).
// A weapon hit passes `pen` and meets armor (`strike`), along `ray` or onto `face`. Without
// `pen` it goes straight in; on a mech, `at: { part, module }` picks the spot and `burn` is
// damage from its own heat. `round` is the direct-fire shot doing it; if that comes out the other
// side, returns what is left of it, { amount, pen }, amount again before difficulty.
function damage(target, amount, source, { types = WEAPON_DAMAGE.mg, from = source, at = null, burn = false, ray = null, face = undefined, pen = null, sure = false, round = undefined } = {}) {
  if (target.hp <= 0) return;
  if (target.type === 'bunker' && target.hp === statsOf(target).maxHp) SOUNDS.alarm(target); // first hit
  const { playerTakes, enemyTakes } = difficulty();
  const shield = !burn && shielded(target) ? ULTIMATES.bulwark.takes : 1; // Bastion
  const multiplier = (target.team === PLAYER ? playerTakes : target.team === ENEMY ? enemyTakes : 1) * shield, taken = amount * multiplier;
  let hit = null;
  if (pen !== null && !at) hit = strike(target, taken, types, { ray, from, face, pen, sure });
  else if (target.body) hit = at ? applyHit(target, at.part, at.module, taken, types, !burn) : hitBody(target, taken, types, from);
  else target.hp -= taken;
  if (target.body) syncHp(target);
  const through = hit?.through;
  if (hit) delete hit.through;
  if (hit?.pen === 'bounce') sparks(target.x, target.y, unitTop(target) * 0.7, 3, '#ffffff'); // glances off
  target.hitFlash = 0.15;
  emit('damage', { target, amount: taken, source, types, round, ...hit });
  if (source) target.lastHitBy = source.id;
  if (!duel && target.team === ENEMY && source?.team === PLAYER) reveal(ENEMY, source);
  if (!duel && target.team === ENEMY && source && (target.targetId < 0 || statsOf(target).kind === 'structure')) alertSquad(target, source);
  if (target.hp <= 0) destroy(target);
  return through && { amount: through.amount / multiplier, pen: through.pen };
}

// Leaves a scorch mark and wreckage in the ground texture for good. Only to look at, so not with the battle's random().
function markWreck(x, y, size) {
  const spot = () => (fxRandom() - 0.5) * size * 1.6;
  const g = groundCanvas.getContext('2d');
  g.fillStyle = '#1a120c66';
  g.beginPath(); g.arc(x, y, size * 1.4, 0, 7); g.fill();
  g.fillStyle = '#2a2522';
  for (let i = 0; i < 4; i++) g.fillRect(x + spot(), y + spot(), 4 + fxRandom() * 6, 3 + fxRandom() * 4);
}

function destroy(u) {
  const size = statsOf(u).size;
  explosion(u.x, u.y, size);
  selected.delete(u.id);
  emit('destroy', { unit: u });

  markWreck(u.x, u.y, size);

  if (u.team === ENEMY && !duel) {
    kills++;
    bounty += statsOf(u).bounty || 0;
    if (statsOf(u).kind !== 'structure' && random() < CRATE_CHANCE) crates.push({ x: u.x, y: u.y });
  }

  // Fuel goes up and hurts everyone nearby, friend or foe; it can set off other barrels.
  const blast = statsOf(u).explodes;
  if (blast) {
    explosion(u.x, u.y, 20, 16, 'fuel');
    for (const o of units) {
      const d = distance(o, u);
      if (o !== u && o.hp > 0 && d < blast.radius) damage(o, blast.damage * (1 - d / blast.radius * 0.5), null, { types: WEAPON_DAMAGE.blast, from: u, pen: ARMOR.blastPen });
    }
  }
}

const shotZ = s => s.startZ + (s.endZ - s.startZ) * shotProgress(s);

function updateShots(dt) {
  shots = shots.filter(s => {
    const dx = s.targetX - s.x, dy = s.targetY - s.y, left = Math.hypot(dx, dy), step = s.speed * dt;
    const from = [s.x, s.y, shotZ(s)];
    if (step < left) { s.x += dx / left * step; s.y += dy / left * step; }
    else { s.x = s.targetX; s.y = s.targetY; }
    if (!s.splash) {
      const stop = flyThrough(s, from, [s.x, s.y, shotZ(s)]);
      if (stop) {
        resolveShot(s, stop.unit, stop.at);
        impactEffects(stop.at, s.weapon, undefined, stop.unit);
        return false;
      }
    }
    if (step < left) return true;

    const impact = { x: s.targetX, y: s.targetY };
    if (s.splash) { // damage falls to half at the edge of the blast; friend or foe
      explosion(s.targetX, s.targetY, 12, 6, 'shell');
      const source = liveUnit(s.sourceId), types = WEAPON_DAMAGE[s.weapon];
      for (const o of units) {
        if (o.hp <= 0) continue;
        const reach = s.splash + statsOf(o).size, d = distance(o, impact);
        if (d < reach) damage(o, s.damage * (1 - d / reach * 0.5), source, { types, from: impact, face: 'top', pen: WEAPONS[s.weapon].pen });
      }
      emit('impact', { shot: s, unit: null, at: [s.targetX, s.targetY, s.endZ] });
    } else {
      resolveShot(s, null, [s.targetX, s.targetY, s.endZ]);
      impactEffects([s.targetX, s.targetY, s.endZ], s.weapon);
    }
    return false;
  });
}

// Fraction of a shot's flight already covered, 0..1.
const shotProgress = s => 1 - Math.hypot(s.targetX - s.x, s.targetY - s.y) / (s.length || 1);

// ---- AI --------------------------------------------------------------------

function thinkPlayer(u, stats, dt) {
  if (u.jump) return;
  const target = u.order === 'attack' ? (duel ? duelTarget(u) : liveUnit(u.targetId)) : null; // a duel's may be where it was last known
  if (u.order === 'attack' && !target) { u.order = null; u.path = []; }

  if (target) { // chase until in range, then stand and shoot
    const close = mixedGuns(u) ? engageRange(u) : stats.range, far = mixedGuns(u) ? maxGunRange(u) : stats.range;
    const gap = distance(u, target) - statsOf(target).size;
    if (gap <= close && !target.lost && hasShot(u, target)) {
      if (!dodging(u)) u.path = [];
      aimAndFire(u, target, stats, dt);
    } else if (gap <= far && !target.lost && hasShot(u, target)) {
      aimAndFire(u, target, stats, dt);
      if ((u.repathTimer -= dt) <= 0) {
        u.repathTimer = 0.8;
        u.path = findPath(u.x, u.y, target.x, target.y);
      }
    } else if ((u.repathTimer -= dt) <= 0) {
      u.repathTimer = 0.8;
      u.path = findPath(u.x, u.y, target.x, target.y);
    }
    return;
  }
  // Otherwise shoot whatever comes in range, even on the move; idle torsos scan around.
  const enemy = nearestTarget(u, otherSide(u.team), mixedGuns(u) ? maxGunRange(u) : stats.range, { accept: o => canSee(u.team, o) && hasShot(u, o) });
  if (enemy) aimAndFire(u, enemy, stats, dt);
  else u.torso = turnToward(u.torso, u.heading + (u.moveBlend > 0.5 ? 0 : Math.sin(missionTime * 0.6 + u.id) * 0.8), dt * 1.5);
  if (u.order === 'move' && !u.path.length) u.order = null;
}

function thinkEnemy(u, stats, dt) {
  if (!stats.weapon) return; // relays, depots
  if (stats.kind === 'structure') {
    const enemy = nearestTarget(u, PLAYER, mixedGuns(u) ? maxGunRange(u) : stats.range, { accept: o => canSee(ENEMY, o, u) && hasShot(u, o) });
    if (enemy) aimAndFire(u, enemy, stats, dt);
    return;
  }
  if (tacticsThink(u, stats, dt)) return; // tactics.js; false at tier 0

  let target = liveUnit(u.targetId);
  const known = target && trackOf(ENEMY, target); // where the enemy last had it
  if (target && (!known || distance(u, known) > stats.aggro * LEASH)) { // lost or too far: go home
    target = null;
    u.targetId = -1;
    u.path = findPath(u.x, u.y, u.homeX, u.homeY);
  }
  if (!target) {
    target = nearestTarget(u, PLAYER, stats.aggro * LEASH, { accept: o => canSee(ENEMY, o, u) });
    if (target) alertSquad(u, target);
    else { // patrol: wander around home now and then
      if ((u.wanderTimer -= dt) <= 0 && !u.path.length) {
        u.wanderTimer = 3 + random() * 4;
        if (u.route) patrolStep(u);
        else u.path = findPath(u.x, u.y, u.homeX + jitter(220), u.homeY + jitter(220));
      }
      u.torso = turnToward(u.torso, u.heading, dt * 4);
      return;
    }
  }

  // Reconsider every 1–2 s, at random so a squad doesn't switch in unison.
  u.retargetTimer = (u.retargetTimer ?? 1) - dt;
  if (u.retargetTimer <= 0) {
    u.retargetTimer = 1 + random();
    const better = bestTarget(u, stats.aggro * LEASH);
    u.lastHitBy = -1;
    if (better && better !== target) {
      target = better;
      u.targetId = better.id;
      u.repathTimer = 0;
    }
  }

  // Fire only at what is seen; otherwise head for where it was last known.
  const seen = canSee(ENEMY, target, u), at = seen ? target : trackOf(ENEMY, target) ?? target;
  const d = distance(u, at) - statsOf(target).size, clear = seen && hasShot(u, target);
  const reach = mixedGuns(u) ? engageRange(u) : stats.range, far = mixedGuns(u) ? maxGunRange(u) : stats.range;
  if (d <= reach * 0.85 && clear) { if (!dodging(u)) u.path = []; }
  else if ((u.repathTimer -= dt) <= 0) { u.repathTimer = 1; u.path = findPath(u.x, u.y, at.x, at.y); }
  if (d <= far && clear) aimAndFire(u, target, stats, dt);
  else u.torso = turnToward(u.torso, u.heading, dt * 4);
}

// ---- Movement --------------------------------------------------------------

// A mech without working legs keeps its route; it walks on if they come back (a reactor cools).
function followPath(u, stats, dt) {
  const legs = mobility(u);
  if (!u.path.length || !stats.speed || !legs || planted(u)) return;
  const [px, py] = u.path[0], dx = px - u.x, dy = py - u.y, d = Math.hypot(dx, dy);
  // A waypoint can be taken by a squadmate (formation slots squeeze together at walls,
  // squads share route corners); pushing for it would last forever. Then stopping beside
  // the last one counts, and a corner is passed once the next leg is clear from here.
  const spotTaken = () => units.some(o => o !== u && o.team === u.team && o.hp > 0 &&
    Math.hypot(o.x - px, o.y - py) < statsOf(o).size + stats.size + 2);
  const next = u.path[1], here = [u.x, u.y];
  const passed = next ? d < TILE && spotTaken() && hasClearPath(here, next) && clearOfStructures(here, next)
    : d < stats.size * 2 && spotTaken(); // two neighbours can hold it out past one body
  if (d < 5 || passed) { u.path.shift(); return; }
  let slow = terrain[tileIndexOf(u)] === TERRAIN.SCRUB ? SCRUB_SLOWDOWN : 1;
  if (fieldZone) slow = fieldSpeed(u, slow);
  const step = Math.min(stats.speed * (u.silent ? SIGNATURE.silent.speed : 1) * slow * legs * dt, d);
  if (u.body) for (const id of modulesWith(u, 'actuator')) if (isWorking(u, id)) addHeat(u, 'module', id, HEAT.walk * step);
  const nx = u.x + dx / d * step, ny = u.y + dy / d * step;
  // A unit a few pixels off its route (waypoints count as reached within 5 px, crowds push)
  // can clip a wall corner. Enemies slide along the wall; player mechs never slide, they
  // plan again from where they stand, so an order is never silently dropped. A route is only
  // good from the spot it was planned at; a push of under a pixel can make it clip again.
  const canSlide = shift => u.team !== PLAYER && !duel && Math.abs(shift) > step * 0.05;
  const plannedHere = u.plannedAt?.[0] === u.x && u.plannedAt[1] === u.y;
  if (isWalkableAt(nx, ny)) { u.x = nx; u.y = ny; }
  else if (canSlide(nx - u.x) && isWalkableAt(nx, u.y)) u.x = nx;
  else if (canSlide(ny - u.y) && isWalkableAt(u.x, ny)) u.y = ny;
  else if (!plannedHere) { u.plannedAt = [u.x, u.y]; u.path = findPath(u.x, u.y, ...u.path.at(-1)); }
  else u.path.shift(); // blocked even on a route planned right here: skip this waypoint
  u.heading = turnToward(u.heading, Math.atan2(dy, dx), dt * 7);
  u.gaitPhase += step * 2.6 / stats.size; // bigger mechs take longer strides
}

// Routes ignore buildings and other units, so an enemy can end up pushing against one.
// Once a second, if it has barely moved: patrols give up, chasers step aside and try again.
function unstickEnemy(u, stats, dt) {
  if (!u.path.length) { u.stuckCheck = null; return; }
  u.stuckCheck ??= { x: u.x, y: u.y, timer: 1 };
  if ((u.stuckCheck.timer -= dt) > 0) return;
  if (distance(u, u.stuckCheck) < stats.speed * 0.2) {
    u.path = u.targetId < 0 ? [] : findPath(u.x, u.y, u.x + jitter(120), u.y + jitter(120));
    u.repathTimer = 0.8;
  }
  u.stuckCheck = null;
}

// Push overlapping units apart. Structures never move.
// ponytail: O(n²) over ~30 units; add a spatial grid if unit counts grow a lot
function separateUnits() {
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      const a = units[i], b = units[j], sa = statsOf(a), sb = statsOf(b);
      const aFixed = sa.kind === 'structure', bFixed = sb.kind === 'structure';
      if (aFixed && bFixed) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
      const overlap = sa.size + sb.size + 2 - d;
      if (overlap <= 0) continue;
      const aShare = aFixed ? 0 : bFixed ? 1 : 0.5, bShare = 1 - aShare;
      const px = dx / d * overlap, py = dy / d * overlap;
      if (a.jump || isWalkableAt(a.x - px * aShare, a.y - py * aShare)) { a.x -= px * aShare; a.y -= py * aShare; }
      if (b.jump || isWalkableAt(b.x + px * bShare, b.y + py * bShare)) { b.x += px * bShare; b.y += py * bShare; }
    }
  }
}

function pickUpCrates() {
  crates = crates.filter(crate => {
    const u = playerUnits().find(m => distance(m, crate) < 20);
    if (!u) return true;
    const max = statsOf(u).maxHp;
    if (u.body) repairBody(u, CRATE_HEAL);
    else u.hp = Math.min(max, u.hp + max * CRATE_HEAL);
    healBurst(crate.x, crate.y);
    return false;
  });
}

// ---- Tick --------------------------------------------------------------------

// No mech left can walk, or none has a gun and no crate on the field could bring one back.
function cannotFight(lance = playerUnits()) {
  return lance.every(stranded) || lance.every(u => disarmed(u) && !(crates.length && rearmable(u)));
}

function update(dt) {
  missionTime += dt;
  if ((fogTimer -= dt) <= 0) { fogTimer = DETECT.step; if (duel) duelSenses(); else { updateFog(); updateSenses(); updateSenses(ENEMY); } }

  for (const u of units) {
    if (u.hp <= 0) continue;
    const stats = statsOf(u), oldX = u.x, oldY = u.y, oldPhase = u.gaitPhase;
    u.cooldown -= dt;
    if (u.groupCd) for (const k of Object.keys(u.groupCd)) u.groupCd[k] -= dt;
    if (dodging(u) && (u.dodge -= dt) <= 0 && u.path[0] === u.dodgeSpot) u.path = [];
    if (duel) duel.side = u.team; // whose word the routes go by
    if (u.team === PLAYER || (duel && u.team === ENEMY)) thinkPlayer(u, stats, dt);
    else if (u.team === ENEMY) thinkEnemy(u, stats, dt);
    if (!(typeof updateJump === 'function' && updateJump(u, dt))) followPath(u, stats, dt);
    if (dt > 0) { u.vx = (u.x - oldX) / dt; u.vy = (u.y - oldY) / dt; } // gunners lead by this
    if (u.team === ENEMY && !duel && mobility(u)) unstickEnemy(u, stats, dt);
    if (u.body) heatStep(u, dt);

    u.hitFlash = Math.max(0, u.hitFlash - dt);
    for (let i = 0; i < u.recoil.length; i++) u.recoil[i] = Math.max(0, u.recoil[i] - dt * (stats.weapon === 'laser' ? 2.5 : 6));
    const moving = Math.hypot(u.x - oldX, u.y - oldY) > 18 * dt ? 1 : 0; // px per second, so any frame rate works
    u.moveBlend += (moving - u.moveBlend) * Math.min(1, dt * 6);
    // A foot plants every half cycle.
    const footPlanted = Math.floor(u.gaitPhase / PI) !== Math.floor(oldPhase / PI);
    if (stats.kind === 'mech' && u.moveBlend > 0.4 && footPlanted && canSee(PLAYER, u)) footDust(u, stats);
  }
  knockTrees();
  updateTrees(dt);
  units = units.filter(u => u.hp > 0);
  separateUnits();
  updateShots(dt);
  updateCountermeasures(dt);
  updateDrones(dt);
  updateDefenses(dt);
  updateMissiles(dt);
  updatePowers();
  updateDebris(dt);

  for (const b of beams) b.life -= dt;
  beams = beams.filter(b => b.life > 0);
  for (const p of pings) p.life -= dt;
  pings = pings.filter(p => p.life > 0);
  updateParticles(dt);
  if (duel) return; // no crates, no objectives; duelTick ends it
  pickUpCrates();

  updateDirector();
  if (fieldZone || fieldChart) updateFieldcraft(dt);
  updateObjectives(dt);
  if (phase !== 'play') return;
  if (!playerUnits().length) endMission(false);
  else if (winCountdown >= 0) { if ((winCountdown -= dt) < 0) endMission(true); }
  else if (!cannotFight()) strandedTimer = STRANDED_GRACE;
  else if ((strandedTimer -= dt) < 0) endMission(false);
}
