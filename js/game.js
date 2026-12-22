// Game state and simulation: units, fog of war, combat, AI and movement.

let units = [];
let shots = [];       // projectiles in flight
let beams = [];       // laser beams, drawn for a moment
let crates = [];      // repair crates on the ground
let pings = [];       // order markers on the ground
let selected = new Set(); // ids of selected player units
let nextId = 1, kills = 0, missionTime = 0;
let salvage = 0;      // credits earned from kills this mission, banked on a win
let objectives = [];  // the current mission's objectives, each with a live `status`
let winCountdown = -1; // seconds until the win screen once primaries are done
let phase = 'brief';  // brief | lab | play | paused | over
let explored, visible; // per tile: ever seen / seen right now
let fogTimer = 0;

// Player units carry upgraded copies of their stats; everyone else shares UNIT_TYPES.
const statsOf = u => u.stats;
const liveUnit = id => units.find(u => u.id === id && u.hp > 0);
const playerUnits = () => units.filter(u => u.team === PLAYER);

// The player sees own units, anything in sight, and structures once discovered.
const isVisibleToPlayer = u =>
  u.team === PLAYER || visible[tileIndexOf(u)] === 1 ||
  (statsOf(u).kind === 'structure' && explored[tileIndexOf(u)] === 1);

function spawnUnit(type, team, [x, y], { slot = -1, tag = null, stats = UNIT_TYPES[type], heading = random() * 2 * PI } = {}) {
  const unit = {
    id: nextId++, type, team, slot, tag, stats, x, y, hp: stats.maxHp,
    heading, torso: heading,       // legs and torso turn separately
    gaitPhase: 0, moveBlend: 0,    // walk cycle and 0..1 how much it is walking
    path: [], order: null, targetId: -1,
    cooldown: random(), repathTimer: 0,
    homeX: x, homeY: y, wanderTimer: random() * 3, // enemy patrol area
    recoil: [0, 0], gunIndex: 0, hitFlash: 0,
  };
  units.push(unit);
  return unit;
}

// Sets up a fresh battle for `mission`. `statsFor(type)` gives each player mech's upgraded stats.
function startMission(mission, statsFor) {
  generateMap(mission.map);
  paintGround();
  units = []; shots = []; beams = []; particles = []; crates = []; pings = [];
  nextId = 1; kills = 0; missionTime = 0; salvage = 0; winCountdown = -1;
  explored = new Uint8Array(MAP_W * MAP_H);
  visible = new Uint8Array(MAP_W * MAP_H);

  // Face the lance toward the middle of the map.
  const [sx, sy] = mission.start[0];
  const facing = Math.atan2(MAP_H / 2 - sy, MAP_W / 2 - sx);
  mission.start.forEach((tile, i) =>
    spawnUnit(ROSTER[i], PLAYER, spawnPoint(...tile), { slot: i, stats: statsFor(ROSTER[i]), heading: facing }));
  for (const [type, tx, ty, tag] of mission.spawns)
    spawnUnit(type, type === 'barrel' ? NEUTRAL : ENEMY, spawnPoint(tx, ty), { tag });

  objectives = mission.objectives.map(o => ({ ...o, status: 'open', total: countLeft(o) }));
  selected = new Set(playerUnits().map(u => u.id));
  updateFog();
  buildCards();
  centerCameraOn([...selected]);
}

// ---- Fog of war ------------------------------------------------------------
// One pixel per tile; the renderer stretches it over the map, which blurs the edges.
const fogCanvas = document.createElement('canvas');
fogCanvas.width = MAP_W;
fogCanvas.height = MAP_H;
const fogCtx = fogCanvas.getContext('2d');
const fogPixels = fogCtx.createImageData(MAP_W, MAP_H);

function updateFog() {
  visible.fill(0);
  for (const u of playerUnits()) {
    const r = statsOf(u).sight / TILE, cx = u.x / TILE, cy = u.y / TILE;
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++)
        if (inBounds(x, y) && (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) {
          visible[tileIndex(x, y)] = 1;
          explored[tileIndex(x, y)] = 1;
        }
  }
  for (let i = 0; i < MAP_W * MAP_H; i++) {
    const p = i * 4;
    fogPixels.data[p] = 8; fogPixels.data[p + 1] = 10; fogPixels.data[p + 2] = 9;
    fogPixels.data[p + 3] = visible[i] ? 0 : explored[i] ? 125 : 238;
  }
  fogCtx.putImageData(fogPixels, 0, 0);
}

// ---- Combat ----------------------------------------------------------------

// Closest unit of `team` whose edge is within `range`.
function nearestTarget(from, team, range, onlyVisible) {
  let best = null, bestDist = Infinity;
  for (const o of units) {
    if (o.team !== team || o.hp <= 0 || (onlyVisible && !isVisibleToPlayer(o))) continue;
    const d = distance(from, o) - statsOf(o).size;
    if (d <= range && d < bestDist) { bestDist = d; best = o; }
  }
  return best;
}

// An enemy that spots or is shot by a player unit calls in idle friends nearby.
// Buildings do too. Friends too far away to give chase head toward the attacker anyway.
function alertSquad(enemy, target) {
  enemy.targetId = target.id;
  enemy.repathTimer = 0;
  for (const o of units)
    if (o.team === ENEMY && statsOf(o).kind !== 'structure' && o.targetId < 0 && distance(o, enemy) < ALERT_RADIUS) {
      if (distance(o, target) < statsOf(o).aggro * LEASH) o.targetId = target.id;
      else o.path = findPath(o.x, o.y, target.x, target.y);
      o.repathTimer = 0;
    }
}

// The most tempting player mech for an enemy: near, shooting at it, or nearly dead.
function bestTarget(enemy, range) {
  let best = null, bestScore = Infinity;
  for (const o of playerUnits()) {
    const d = distance(enemy, o);
    if (o.hp <= 0 || d > range) continue;
    let score = d - TARGET_BIAS.wounded * (1 - o.hp / statsOf(o).maxHp);
    if (o.id === enemy.targetId) score -= TARGET_BIAS.current;
    if (o.id === enemy.lastHitBy) score -= TARGET_BIAS.attacker;
    if (score < bestScore) { bestScore = score; best = o; }
  }
  return best;
}

// Twist the torso toward the target and fire once it lines up. Heavier units twist slower.
function aimAndFire(u, target, stats, dt) {
  const angle = Math.atan2(target.y - u.y, target.x - u.x);
  const twistSpeed = stats.kind === 'structure' ? 3 : 70 / stats.size * (stats.twist || 1);
  u.torso = turnToward(u.torso, angle, dt * twistSpeed);
  const offAxis = Math.abs(turnToward(u.torso, angle, 9) - u.torso);
  if (offAxis < 0.25 && u.cooldown <= 0) fire(u, target, stats);
}

function fire(u, target, stats) {
  u.cooldown = stats.reload * (0.9 + random() * 0.2);
  u.gunIndex = (u.gunIndex + 1) % RIGS[u.type].muzzles.length; // alternate guns
  u.recoil[u.gunIndex] = 1;
  const muzzle = muzzlePosition(u, u.gunIndex);
  const hitZ = stats.weapon === 'mortar' ? 4 : unitTop(target) * 0.55;
  muzzleEffects(u, stats, muzzle);

  if (stats.weapon === 'laser') { // instant hit
    beams.push({ from: muzzle, to: [target.x, target.y, hitZ], life: 0.25, color: u.team === PLAYER ? '#8ff6ff' : '#ff6b5e' });
    damage(target, stats.damage, u);
    sparks(target.x, target.y, hitZ, 10, u.team === PLAYER ? '#c8fbff' : '#ff8a7a');
    return;
  }
  const tx = target.x + jitter(10), ty = target.y + jitter(10);
  shots.push({
    x: muzzle[0], y: muzzle[1], startZ: muzzle[2], endZ: hitZ, targetX: tx, targetY: ty,
    length: Math.hypot(tx - muzzle[0], ty - muzzle[1]), speed: stats.projectileSpeed,
    damage: stats.damage, splash: stats.splash || 0, weapon: stats.weapon,
    team: u.team, sourceId: u.id, targetId: target.id,
  });
  if (stats.weapon === 'mortar') SOUNDS.whistle({ x: tx, y: ty }, shots.at(-1).length / stats.projectileSpeed);
}

function damage(target, amount, source) {
  if (target.hp <= 0) return;
  if (target.type === 'bunker' && target.hp === statsOf(target).maxHp) SOUNDS.alarm(target); // first hit
  const { playerTakes, enemyTakes } = DIFFICULTY[option('difficulty')];
  target.hp -= amount * (target.team === PLAYER ? playerTakes : target.team === ENEMY ? enemyTakes : 1);
  target.hitFlash = 0.15;
  if (source) target.lastHitBy = source.id;
  if (target.team === ENEMY && source && (target.targetId < 0 || statsOf(target).kind === 'structure')) alertSquad(target, source);
  if (target.hp <= 0) destroy(target);
}

function destroy(u) {
  const size = statsOf(u).size;
  explosion(u.x, u.y, size);
  selected.delete(u.id);

  // Leave a scorch mark and wreckage in the ground texture for good.
  const g = groundCanvas.getContext('2d');
  g.fillStyle = '#1a120c66';
  g.beginPath(); g.arc(u.x, u.y, size * 1.4, 0, 7); g.fill();
  g.fillStyle = '#2a2522';
  for (let i = 0; i < 4; i++) g.fillRect(u.x + jitter(size * 1.6), u.y + jitter(size * 1.6), 4 + random() * 6, 3 + random() * 4);

  if (u.team === ENEMY) {
    kills++;
    salvage += statsOf(u).bounty || 0;
    if (statsOf(u).kind !== 'structure' && random() < CRATE_CHANCE) crates.push({ x: u.x, y: u.y });
  }

  // Fuel goes up and hurts everyone nearby, friend or foe; it can set off other barrels.
  const blast = statsOf(u).explodes;
  if (blast) {
    explosion(u.x, u.y, 20);
    for (const o of units) {
      const d = distance(o, u);
      if (o !== u && o.hp > 0 && d < blast.radius) damage(o, blast.damage * (1 - d / blast.radius * 0.5), null);
    }
  }
}

function updateShots(dt) {
  shots = shots.filter(s => {
    const dx = s.targetX - s.x, dy = s.targetY - s.y, left = Math.hypot(dx, dy), step = s.speed * dt;
    if (step < left) { s.x += dx / left * step; s.y += dy / left * step; return true; }

    const source = liveUnit(s.sourceId), impact = { x: s.targetX, y: s.targetY };
    if (s.splash) { // damage falls to half at the edge of the blast
      explosion(s.targetX, s.targetY, 12, 6);
      for (const o of units) {
        if (o.team === s.team || o.hp <= 0) continue;
        const reach = s.splash + statsOf(o).size, d = distance(o, impact);
        if (d < reach) damage(o, s.damage * (1 - d / reach * 0.5), source);
      }
    } else {
      const target = liveUnit(s.targetId);
      if (target && distance(target, impact) < statsOf(target).size + 12) damage(target, s.damage, source);
      sparks(s.targetX, s.targetY, s.endZ);
    }
    return false;
  });
}

// Fraction of a shot's flight already covered, 0..1.
const shotProgress = s => 1 - Math.hypot(s.targetX - s.x, s.targetY - s.y) / (s.length || 1);

// ---- AI --------------------------------------------------------------------

function thinkPlayer(u, stats, dt) {
  const target = u.order === 'attack' ? liveUnit(u.targetId) : null;
  if (u.order === 'attack' && !target) { u.order = null; u.path = []; }

  if (target) { // chase until in range, then stand and shoot
    if (distance(u, target) - statsOf(target).size <= stats.range) {
      u.path = [];
      aimAndFire(u, target, stats, dt);
    } else if ((u.repathTimer -= dt) <= 0) {
      u.repathTimer = 0.8;
      u.path = findPath(u.x, u.y, target.x, target.y);
    }
    return;
  }
  // Otherwise shoot whatever comes in range, even on the move; idle torsos scan around.
  const enemy = nearestTarget(u, ENEMY, stats.range, true);
  if (enemy) aimAndFire(u, enemy, stats, dt);
  else u.torso = turnToward(u.torso, u.heading + (u.moveBlend > 0.5 ? 0 : Math.sin(missionTime * 0.6 + u.id) * 0.8), dt * 1.5);
  if (u.order === 'move' && !u.path.length) u.order = null;
}

function thinkEnemy(u, stats, dt) {
  if (!stats.weapon) return; // relays, depots
  if (stats.kind === 'structure') {
    const enemy = nearestTarget(u, PLAYER, stats.range);
    if (enemy) aimAndFire(u, enemy, stats, dt);
    return;
  }

  let target = liveUnit(u.targetId);
  if (target && distance(u, target) > stats.aggro * LEASH) { // give up and go home
    target = null;
    u.targetId = -1;
    u.path = findPath(u.x, u.y, u.homeX, u.homeY);
  }
  if (!target) {
    target = nearestTarget(u, PLAYER, stats.aggro);
    if (target) alertSquad(u, target);
    else { // patrol: wander around home now and then
      if ((u.wanderTimer -= dt) <= 0 && !u.path.length) {
        u.wanderTimer = 3 + random() * 4;
        u.path = findPath(u.x, u.y, u.homeX + jitter(220), u.homeY + jitter(220));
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

  const d = distance(u, target) - statsOf(target).size;
  if (d <= stats.range * 0.85) u.path = [];
  else if ((u.repathTimer -= dt) <= 0) { u.repathTimer = 1; u.path = findPath(u.x, u.y, target.x, target.y); }
  if (d <= stats.range) aimAndFire(u, target, stats, dt);
  else u.torso = turnToward(u.torso, u.heading, dt * 4);
}

// ---- Movement --------------------------------------------------------------

function followPath(u, stats, dt) {
  if (!u.path.length || !stats.speed) return;
  const [px, py] = u.path[0], dx = px - u.x, dy = py - u.y, d = Math.hypot(dx, dy);
  if (d < 5) { u.path.shift(); return; }
  const slow = terrain[tileIndexOf(u)] === TERRAIN.SCRUB ? SCRUB_SLOWDOWN : 1;
  const step = Math.min(stats.speed * slow * dt, d);
  const nx = u.x + dx / d * step, ny = u.y + dy / d * step;
  // Routes can clip a wall corner by a few pixels. Enemies slide along the wall to get past it;
  // player mechs stop there on purpose, so corners need some care.
  const canSlide = shift => u.team !== PLAYER && Math.abs(shift) > step * 0.05;
  if (isWalkableAt(nx, ny)) { u.x = nx; u.y = ny; }
  else if (canSlide(nx - u.x) && isWalkableAt(nx, u.y)) u.x = nx;
  else if (canSlide(ny - u.y) && isWalkableAt(u.x, ny)) u.y = ny;
  else u.path.shift(); // truly blocked: skip this waypoint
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
      if (isWalkableAt(a.x - px * aShare, a.y - py * aShare)) { a.x -= px * aShare; a.y -= py * aShare; }
      if (isWalkableAt(b.x + px * bShare, b.y + py * bShare)) { b.x += px * bShare; b.y += py * bShare; }
    }
  }
}

function pickUpCrates() {
  crates = crates.filter(crate => {
    const u = playerUnits().find(m => distance(m, crate) < 20);
    if (!u) return true;
    const max = statsOf(u).maxHp;
    u.hp = Math.min(max, u.hp + max * CRATE_HEAL);
    healBurst(crate.x, crate.y);
    return false;
  });
}

// ---- Tick --------------------------------------------------------------------

function update(dt) {
  missionTime += dt;
  if ((fogTimer -= dt) <= 0) { fogTimer = 0.2; updateFog(); }

  for (const u of units) {
    if (u.hp <= 0) continue;
    const stats = statsOf(u), oldX = u.x, oldY = u.y, oldPhase = u.gaitPhase;
    u.cooldown -= dt;
    if (u.team === PLAYER) thinkPlayer(u, stats, dt);
    else if (u.team === ENEMY) thinkEnemy(u, stats, dt);
    followPath(u, stats, dt);
    if (u.team === ENEMY) unstickEnemy(u, stats, dt);

    u.hitFlash = Math.max(0, u.hitFlash - dt);
    for (let i = 0; i < u.recoil.length; i++) u.recoil[i] = Math.max(0, u.recoil[i] - dt * (stats.weapon === 'laser' ? 2.5 : 6));
    const moving = Math.hypot(u.x - oldX, u.y - oldY) > 18 * dt ? 1 : 0; // px per second, so any frame rate works
    u.moveBlend += (moving - u.moveBlend) * Math.min(1, dt * 6);
    // A foot plants every half cycle.
    const footPlanted = Math.floor(u.gaitPhase / PI) !== Math.floor(oldPhase / PI);
    if (stats.kind === 'mech' && u.moveBlend > 0.4 && footPlanted && isVisibleToPlayer(u)) footDust(u, stats);
  }
  units = units.filter(u => u.hp > 0);
  separateUnits();
  updateShots(dt);

  for (const b of beams) b.life -= dt;
  beams = beams.filter(b => b.life > 0);
  for (const p of pings) p.life -= dt;
  pings = pings.filter(p => p.life > 0);
  updateParticles(dt);
  pickUpCrates();

  updateObjectives();
  if (phase !== 'play') return;
  if (!playerUnits().length) endMission(false);
  else if (winCountdown >= 0 && (winCountdown -= dt) < 0) endMission(true);
}

// ---- Objectives -----------------------------------------------------------------

// How many targets an objective still has standing (destroy objectives only).
function countLeft(o) {
  if (o.type === 'destroy') return units.filter(u => u.tag === o.tag && u.hp > 0).length;
  if (o.type === 'destroyAll') return units.filter(u => u.team === ENEMY && u.type === o.unitType && u.hp > 0).length;
  return 0;
}

// Objectives settle as soon as they can. noLosses and time stay open until the
// mission is won (see settleObjectives), but can fail early.
function updateObjectives() {
  for (const o of objectives) {
    if (o.status !== 'open') continue;
    if (o.type === 'destroy' || o.type === 'destroyAll') { if (!countLeft(o)) o.status = 'done'; }
    else if (o.type === 'reach') {
      const spot = { x: (o.at[0] + 0.5) * TILE, y: (o.at[1] + 0.5) * TILE };
      if (playerUnits().some(u => distance(u, spot) < TILE * 1.5)) o.status = 'done';
    }
    else if (o.type === 'noLosses') { if (playerUnits().length < ROSTER.length) o.status = 'failed'; }
    else if (o.type === 'time') { if (missionTime > o.limit) o.status = 'failed'; }
  }
  if (winCountdown < 0 && objectives.filter(o => o.primary).every(o => o.status === 'done')) winCountdown = 1.2;
}

function settleObjectives() {
  for (const o of objectives) if (o.status === 'open' && (o.type === 'noLosses' || o.type === 'time')) o.status = 'done';
}
