// Rockets and missiles: launcher modules fire salvoes that fly on their own until they hit
// something, come down or run out of fuel, then burst. Data: MUNITIONS (weapons.js) and the
// launcher modules in BODIES.

let missiles = []; // in flight, or waiting their turn in a salvo
let clouds = [];   // flares, chaff and smoke: { id, kind, x, y, z, vx, vy, age }
let drones = [];   // in the air: { id, drone, kind, team, sourceId, x, y, z, life, hp, angle, targetId, spot }

const SALVO_GAP = 0.12; // s between the rockets of a salvo
const LOCK_GAP = 0.25;  // s a lock survives its gunner looking away
const FALL = 220;       // px/s², how a missile that lost its guidance comes down

const launchersOf = u => u.body ? modulesWith(u, 'launcher') : [];

// Working kit of a role: a mech's modules, or a vehicle's fixed `gear` (UNIT_TYPES).
function kit(u, role) {
  if (u.body) return modulesWith(u, role).filter(id => isWorking(u, id)).map(id => ({ id, def: moduleOf(u, id), state: u.body.modules[id] }));
  const def = statsOf(u).gear?.[role];
  if (!def || u.hp <= 0) return [];
  u.gear ??= {};
  u.gear[role] ??= { ammo: def.ammo };
  return [{ id: role, def, state: u.gear[role] }];
}
const jammerOn = u => !u.silent && powered(u) && kit(u, 'jammer').length > 0;
const jamming = (team, at) => units.some(u => u.team === team && u.hp > 0 && jammerOn(u) && distance(u, at) <= MODULE_ROLES.jammer.radius);
const otherSide = team => team === PLAYER ? ENEMY : PLAYER;
const roundsLeft = u => launchersOf(u).reduce((n, id) => n + u.body.modules[id].ammo, 0);

// ---- Guidance ---------------------------------------------------------------------------

const designatorsOf = team => units.filter(u => u.team === team && u.hp > 0 && u.body && powered(u)
  && modulesWith(u, 'designator').some(id => isWorking(u, id)));
// Drones that mark what they see for laser rockets, from above the rock.
const lasedFromAbove = (team, target) => drones.some(d => d.team === team && DRONES[d.kind]?.lases && distance(d, target) <= DRONES[d.kind].sight && smokeStop([d.x, d.y], [target.x, target.y]) === 1);
const spottersOf = team => drones.filter(d => d.team === team && d.kind === 'spotter' && d.hp > 0);
const lasersOf = team => designatorsOf(team).length + spottersOf(team).length;
const sightLine = (a, b) => sightThrough([a.x, a.y], [b.x, b.y]);
const spotterPaints = (d, target) => d.targetId === target.id && distance(d, target) <= DRONES.spotter.paint
  && smokeStop([d.x, d.y], [target.x, target.y]) === 1;

// What keeps a guided missile on `target`: a friend lasing it (laser), or its shooter still
// tracking and seeing it (wire, and seekers before launch).
function hasContact(guidance, team, shooter, target) {
  if (guidance === 'laser') return designatorsOf(team).some(d => !d.silent && distance(d, target) <= MODULE_ROLES.designator.range && sightLine(d, target))
    || spottersOf(team).some(d => spotterPaints(d, target)) || lasedFromAbove(team, target);
  const t = trackOf(team, target);
  if (!shooter || !powered(shooter) || t?.age !== 0 || t.level < 2) return false;
  const bare = lineOfSight([shooter.x, shooter.y], [target.x, target.y]); // radio gets through smoke
  if (guidance === 'arm') return bare && emits(target);
  return guidance === 'radar' ? bare : sightLine(shooter, target);
}

// A guided pod needs a lock first: contact held `time` s while its gunner stays on the target;
// all but a designator need it tracked, not just identified. True once locked.
function holdLock(u, target, guidance, time, dt) {
  if (!hasContact(guidance, u.team, u, target) || (guidance !== 'laser' && trackOf(u.team, target).level < 3)) { u.lock = null; return false; }
  if (u.lock?.id !== target.id || missionTime - u.lock.at > LOCK_GAP) u.lock = { id: target.id, t: 0, time, at: missionTime };
  u.lock.at = missionTime;
  const locked = () => u.lock.t >= time - 1e-9;
  if (!locked()) { u.lock.t += dt; if (locked()) emit('lock', { unit: u, target }); }
  return locked();
}

// What a guided missile is after: a seeker may have been drawn onto something else.
const homingOn = m => m.seekId === undefined ? m.targetId : m.seekId;

// How far `team` has got on locking `target`: 0..1, and 1 while a guided missile is after it.
function lockProgress(target, team) {
  if (team === ENEMY && target.threat !== undefined) return target.threat; // a duel's page is told it
  if (missiles.some(m => m.team === team && m.guidance && homingOn(m) === target.id)) return 1;
  return Math.max(0, ...units.filter(u => u.team === team && u.hp > 0 && u.lock?.id === target.id && missionTime - u.lock.at < LOCK_GAP)
    .map(u => Math.min(1, u.lock.t / u.lock.time)));
}

// Only a passive receiver tells a mech it is being locked.
const warnedOf = u => sensorsOf(u).includes('esm') && lockProgress(u, otherSide(u.team)) > 0;
// A lock the receiver hears, or a guided missile already in the air after this unit.
const inboundOn = u => missiles.some(m => m.guidance && m.team !== u.team && homingOn(m) === u.id);
const threatened = u => u.threat !== undefined ? u.threat > 0 : warnedOf(u) || inboundOn(u);
const CM_FLAG = { flare: 'FLR', chaff: 'CHF', smoke: 'SMK' };
const chargesLeft = u => u.body ? modulesWith(u, 'cm').map(id => ({ kind: moduleOf(u, id).kind, ammo: u.body.modules[id].ammo })) : [];

// ---- Launch ------------------------------------------------------------------------------

// Fires a salvo at `target` from every loaded pod that reaches it with no squadmate in the
// line or near the burst, once locked if guided and reloaded. `dt` is the time spent aiming.
// True if anything left the rails.
function tryLaunch(u, target, dt = 0) {
  if (!powered(u)) return false;
  let launched = false;
  const d = distance(u, target);
  for (const { id, def: pod, state: m } of kit(u, 'launcher')) {
    const def = MUNITIONS[pod.munition];
    if (!m.ammo || d > def.range || d < def.minRange) continue;
    if (clearShot(u, target, def.spread, 0) || clearShot(u, target, def.spread, def.splash)) continue;
    // With no designator left on the team, a laser pod fires unguided.
    const guidance = def.guidance === 'laser' && !lasersOf(u.team) && !lasedFromAbove(u.team, target) ? null : def.guidance ?? null;
    if (guidance && !holdLock(u, target, guidance, def.lockTime, dt)) continue;
    if (missionTime < (m.readyAt ?? 0) || (u.body && !(u.heatOverride || belowHold(u, id)))) continue;
    const n = Math.min(pod.salvo, m.ammo), from = [u.x, u.y, unitTop(u) * 0.85];
    m.ammo -= n;
    m.readyAt = missionTime + pod.reload;
    if (u.body) addHeat(u, 'module', id, pod.heat);
    for (let i = 0; i < n; i++) missiles.push({ ...lob(u, target, pod.munition, from), guidance, wait: i * SALVO_GAP, delay: i * SALVO_GAP });
    u.firedAt = missionTime;
    SOUNDS.rocket(u);
    const ahead = vNormalize([target.x - u.x, target.y - u.y, 0]);
    backblast(from, ahead);
    emit('launch', { unit: u, target, module: id });
    launched = true;
  }
  return launched;
}

// ---- Seekers -----------------------------------------------------------------------------

const decoyStrength = c => COUNTERMEASURES[c.kind].strength * (1 - c.age / COUNTERMEASURES[c.kind].life / 2);
// What a decoy shows on `channel`, counting the ones bunched with it.
const decoyReading = (c, channel) => clouds.reduce((sum, o) =>
  sum + (COUNTERMEASURES[o.kind].channel === channel && distance(o, c) < SEEKER.pair ? decoyStrength(o) : 0), 0);

// The brightest thing on the seeker's channels in the cone ahead of it: { id, at } or null.
function seek(m) {
  const channels = SEEKERS[m.guidance], here = [m.x, m.y, m.z], ahead = vNormalize([m.vx, m.vy, m.vz]);
  let best = null, top = 0;
  const weigh = (id, at, reading) => {
    const to = vSub(at, here), flat = Math.hypot(to[0], to[1]);
    if (flat > SEEKER.range || vDot(ahead, vNormalize(to)) < Math.cos(SEEKER.fov)) return;
    const score = reading() * (SEEKER.near / Math.max(flat, SEEKER.near)) ** 2 * (id === m.seekId ? SEEKER.stick : 1);
    if (score <= top || !(channels.includes('thermal') ? sightThrough : lineOfSight)(here, at)) return;
    best = { id, at };
    top = score;
  };
  for (const o of units) if (o.hp > 0 && o.id !== m.sourceId) weigh(o.id, [o.x, o.y, chestHeight(o)], () => Math.min(...channels.map(c => signature(o, c))));
  for (const d of drones) if (d.kind === 'decoy' && d.hp > 0) weigh(d.id, [d.x, d.y, d.z], () => Math.min(...channels.map(c => DRONES.decoy[c] ?? 0)));
  for (const c of clouds) if (COUNTERMEASURES[c.kind].channel) weigh(c.id, [c.x, c.y, c.z], () => Math.min(...channels.map(ch => decoyReading(c, ch))));
  return best;
}

// Turns a guided missile toward its mark, holding some height until close. A laser or wire
// missile that loses contact loses guidance for good and comes down where it was heading; a
// seeker flies on straight and keeps looking.
function steer(m, dt) {
  let at;
  if (SEEKERS[m.guidance]) {
    const mark = seek(m);
    m.drop = 0;
    if (!mark && homingOn(m) !== null) emit('missileLost', { missile: m, reason: m.guidance });
    m.seekId = mark?.id ?? null;
    if (!mark) return;
    at = mark.at;
  } else {
    const target = liveUnit(m.targetId);
    if (!target || !hasContact(m.guidance, m.team, liveUnit(m.sourceId), target)) {
      emit('missileLost', { missile: m, reason: target ? m.guidance : 'target' });
      m.guidance = null;
      m.drop = FALL;
      return;
    }
    at = [target.x, target.y, chestHeight(target)];
  }
  const def = MUNITIONS[m.weapon], flat = Math.hypot(at[0] - m.x, at[1] - m.y);
  const want = vNormalize([at[0] - m.x, at[1] - m.y, at[2] + Math.min(def.arc, flat * 0.25) - m.z]);
  const dir = vNormalize([m.vx, m.vy, m.vz]), angle = Math.acos(clamp(vDot(dir, want), -1, 1));
  const k = angle > 1e-6 ? Math.min(1, def.turn * dt / angle) : 1;
  [m.vx, m.vy, m.vz] = vScale(vNormalize(vAdd(vScale(dir, 1 - k), vScale(want, k))), def.speed);
  m.drop = 0;
  emit('steer', { missile: m, at });
}

// ---- Countermeasures ---------------------------------------------------------------------

const makeCloud = (kind, [x, y, z], [vx, vy] = [0, 0]) => ({ id: -nextId++, kind, x, y, z, vx, vy, age: 0 });

// Throws one charge of `kind` from a working module, across the line to `threat`.
function deploy(u, kind, threat) {
  const id = modulesWith(u, 'cm').find(id => {
    const m = u.body.modules[id];
    return moduleOf(u, id).kind === kind && m.ammo > 0 && missionTime >= (m.readyAt ?? 0) && isWorking(u, id);
  });
  if (!id) return;
  const def = COUNTERMEASURES[kind], m = u.body.modules[id];
  m.ammo--;
  m.readyAt = missionTime + def.cooldown;
  const across = Math.atan2(u.y - threat.y, u.x - threat.x) + PI / 2;
  for (let i = 0; i < def.count; i++) {
    const a = across + (i % 2) * PI + tri() * 0.3, z = kind === 'smoke' ? 0 : chestHeight(u);
    clouds.push(makeCloud(kind, [u.x, u.y, z], [Math.cos(a) * def.speed, Math.sin(a) * def.speed]));
  }
  SOUNDS.countermeasure(u, kind);
  emit('countermeasure', { unit: u, kind });
}

// Automatic unless held: throws what counters each missile coming in, and smoke against a lock
// a passive receiver hears.
function defend(u) {
  const incoming = missiles.filter(m => m.guidance && m.team !== u.team && homingOn(m) === u.id && distance(m, u) < CM_TRIGGER);
  for (const m of incoming) for (const kind of COUNTERS[m.guidance] ?? []) deploy(u, kind, m);
  if (!incoming.length && warnedOf(u)) {
    const locker = units.find(o => o.team !== u.team && o.hp > 0 && o.lock?.id === u.id && missionTime - o.lock.at < LOCK_GAP);
    if (locker) deploy(u, 'smoke', locker);
  }
}

function updateCountermeasures(dt) {
  clouds = clouds.filter(c => {
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    if (c.kind === 'flare') flareTrail(c);
    return (c.age += dt) < COUNTERMEASURES[c.kind].life;
  });
  for (const u of units) if (u.body && u.hp > 0 && !u.cmHold && powered(u)) defend(u);
}

// `dir` is the velocity in units of the munition's speed; `drop` pulls it down (px/s²).
function makeMissile(u, target, weapon, from, dir, drop = 0) {
  const def = MUNITIONS[weapon];
  return { weapon, team: u.team, sourceId: u.id, targetId: target.id, origin: { x: from[0], y: from[1] },
    x: from[0], y: from[1], z: from[2], vx: dir[0] * def.speed, vy: dir[1] * def.speed, vz: dir[2] * def.speed, drop,
    fuel: def.fuel, maxFuel: def.fuel, wait: 0, delay: 0, born: missionTime, guidance: null };
}

// An unguided rocket, aimed with scatter and some lead, climbing `arc` px on the way so that
// it comes down to the target's height at the aim point and, on a miss, flies on into the ground.
function lob(u, target, weapon, from) {
  const def = MUNITIONS[weapon], early = Math.hypot(target.x - from[0], target.y - from[1]) / def.speed;
  const ax = target.x + (target.vx || 0) * early - from[0], ay = target.y + (target.vy || 0) * early - from[1];
  const yaw = Math.atan2(ay, ax) + tri() * def.spread, t = Math.hypot(ax, ay) * (1 + tri() * def.spread) / def.speed;
  const drop = 8 * def.arc / (t * t), climb = (chestHeight(target) - from[2]) / t + drop * t / 2;
  return makeMissile(u, target, weapon, from, [Math.cos(yaw), Math.sin(yaw), climb / def.speed], drop);
}

function updateMissiles(dt) {
  missiles = missiles.filter(m => {
    if (m.wait > 0) { if ((m.wait -= dt) <= 0) launchPuff([m.x, m.y, m.z]); return true; }
    if (m.guidance) steer(m, Math.min(dt, m.fuel));
    const step = Math.min(dt, m.fuel), from = [m.x, m.y, m.z];
    const to = [m.x + m.vx * step, m.y + m.vy * step, m.z + m.vz * step - m.drop * step * step / 2];
    m.vz -= m.drop * step;
    m.fuel -= step;
    const hit = sweepShot(from, to, m.sourceId);
    if (hit) return detonate(m, lerp3(from, to, hit.t), hit.unit);
    if (to[2] <= 0) return detonate(m, lerp3(from, to, from[2] / (from[2] - to[2])), null);
    [m.x, m.y, m.z] = to;
    const decoy = m.guidance && m.seekId < 0 && (clouds.find(c => c.id === m.seekId) || drones.find(d => d.id === m.seekId && d.kind === 'decoy'));
    if (decoy && Math.hypot(decoy.x - m.x, decoy.y - m.y, decoy.z - m.z) < SEEKER.fuse) {
      if (decoy.drone) decoy.hp = 0;
      return detonate(m, to, null);
    }
    if (m.fuel <= 1e-9) return detonate(m, to, null);
    const [lx, ly] = laneOf(m, missionTime);
    exhaust(m.x + lx - m.vx * 0.04, m.y + ly - m.vy * 0.04, m.z - m.vz * 0.04);
    return true;
  });
}

// Where a rocket is drawn beside its true path, so that a salvo reads as separate rounds: each
// gets its own lane, leaving from the tube and closing on the target. Looks only.
function laneOf(m, now) {
  const i = Math.round(m.delay / SALVO_GAP), target = liveUnit(m.targetId);
  const open = clamp((now - m.born - m.delay) * 3, 0, 1) * (target ? clamp(Math.hypot(target.x - m.x, target.y - m.y) / 110, 0, 1) : 1);
  const off = (i % 2 ? 1 : -1) * (5 + 8 * (Math.floor(i / 2) % 2) + Math.sin(now * 11 + i * 2.3) * 1.2) * open;
  const n = Math.hypot(m.vx, m.vy) || 1;
  return [-m.vy / n * off || 0, m.vx / n * off || 0];
}

// The warhead goes off at `at`: into `unit` along the flight path, and on whoever stands
// within the blast, friend or foe. Returns false, so the missile is gone.
function detonate(m, at, unit) {
  const def = MUNITIONS[m.weapon], source = liveUnit(m.sourceId), { types, pen, sure } = def;
  const impact = { x: at[0], y: at[1] };
  const seen = surfaceOf(unit, at);
  explosion(seen[0], seen[1], 6, seen[2], 'burst');
  if (unit && statsOf(unit).kind === 'structure') addSoot(...seen, 8);
  if (unit) {
    const dir = vNormalize([m.vx, m.vy, m.vz]);
    damage(unit, def.damage, source, { types, pen, sure, from: m.origin, ray: { origin: vSub(at, vScale(dir, 40)), dir } });
  }
  if (def.splash) for (const o of units) {
    if (o === unit || o.hp <= 0) continue;
    const reach = def.splash + statsOf(o).size, d = distance(o, impact);
    if (d < reach) damage(o, def.damage * (1 - d / reach * 0.5), source, { types, pen, sure, from: impact });
  }
  emit('detonate', { missile: m, unit, at });
  return false;
}

// ---- Drones ------------------------------------------------------------------------------

// Where a bay would send its drone now: { targetId?, spot? }, or null to hold it.
function droneTask(u, spec, kind) {
  if (ORBIT_DRONES.includes(kind) && kind !== 'spotter') return missionTime > 1 ? {} : null;
  if (kind === 'loiter') {
    const known = [...tracks[u.team]].filter(([id, t]) => liveUnit(id)?.team === otherSide(u.team) && distance(u, t) <= spec.range) // any blip
      .sort(([, a], [, b]) => distance(u, a) - distance(u, b))[0];
    return known ? { spot: { x: known[1].x, y: known[1].y } } : null;
  }
  const prey = units.filter(o => o.team === otherSide(u.team) && o.hp > 0 && statsOf(o).weapon && distance(u, o) <= spec.range && canSee(u.team, o, u))
    .sort((a, b) => distance(u, a) - distance(u, b))[0];
  return prey ? { targetId: prey.id } : null;
}

function launchDrones(u) {
  if (u.silent || !powered(u)) return; // radio silence: nothing to fly it with
  for (const { id, def, state } of kit(u, 'droneBay')) {
    const spec = DRONES[def.kind];
    if (!state.ammo || missionTime < (state.readyAt ?? 0) || drones.some(d => d.sourceId === u.id && d.bay === id)) continue;
    const task = droneTask(u, spec, def.kind);
    if (!task) continue;
    state.ammo--;
    state.readyAt = missionTime + spec.cooldown;
    const drone = { id: -nextId++, drone: true, kind: def.kind, team: u.team, sourceId: u.id, bay: id, x: u.x, y: u.y, z: unitTop(u),
      life: spec.life, hp: spec.hp, angle: 0, targetId: null, spot: { x: u.x, y: u.y }, ...task };
    drones.push(drone);
    emit('droneLaunch', { unit: u, drone });
  }
}

// Moves `d` toward (x, y) at height z. True once it has arrived.
function flyTo(d, x, y, z, speed, dt) {
  const gap = Math.hypot(x - d.x, y - d.y), step = Math.min(speed * dt, gap);
  if (gap > 1e-6) { d.x += (x - d.x) / gap * step; d.y += (y - d.y) / gap * step; }
  d.x = clamp(d.x, 1, WORLD_W - 1); // never off the map
  d.y = clamp(d.y, 1, WORLD_H - 1);
  d.z += (z - d.z) * Math.min(1, speed * dt / Math.max(gap, speed * dt));
  return gap - step < 8;
}

// Flies `d` onto `target` and goes off against it. True once it has.
function dive(d, target, speed, dt) {
  const z = chestHeight(target);
  if (!flyTo(d, target.x, target.y, z, speed * 1.3, dt) || Math.abs(d.z - z) > 10) return false;
  const heading = Math.atan2(target.y - d.y, target.x - d.x);
  detonate({ weapon: DRONES[d.kind].warhead, sourceId: d.sourceId, origin: { x: d.x, y: d.y },
    vx: Math.cos(heading), vy: Math.sin(heading), vz: -0.5 }, [d.x, d.y, d.z], target);
  return true;
}

function circle(d, centre, radius, speed, dt) {
  d.angle += 0.7 * speed / Math.max(radius, 1) * dt; // the mark leads slowly enough to be caught up
  flyTo(d, centre.x + Math.cos(d.angle) * radius, centre.y + Math.sin(d.angle) * radius, DRONE_HEIGHT, speed, dt);
}

// What an airborne sensor picks out below: the nearest enemy bright enough to identify.
const spotted = d => units.filter(o => o.team === otherSide(d.team) && o.hp > 0 && statsOf(o).weapon
  && signature(o, 'visual') * (DRONES[d.kind].sight / Math.max(1, distance(d, o))) ** 2 >= DETECT.identified
  && smokeStop([d.x, d.y], [o.x, o.y]) === 1).sort((a, b) => distance(d, a) - distance(d, b))[0];

// One step of a drone's flight; false once it is spent, landed or has gone off.
function flyDrone(d, dt) {
  const spec = DRONES[d.kind], carrier = liveUnit(d.sourceId);
  if ((d.life -= dt) <= 0 || d.hp <= 0) return false;
  if (d.kind === 'recon' || d.kind === 'picket' || d.kind === 'decoy') {
    if (carrier) d.spot = { x: carrier.x, y: carrier.y };
    circle(d, d.spot, spec.orbit, spec.speed, dt);
  } else if (d.kind === 'overwatch') circle(d, d.spot, spec.orbit, spec.speed, dt);
  else if (d.kind === 'relay') {
    const mates = units.filter(o => o.team === d.team && o.hp > 0 && statsOf(o).kind === 'mech');
    d.spot = mates.length
      ? { x: mates.reduce((s, o) => s + o.x, 0) / mates.length, y: mates.reduce((s, o) => s + o.y, 0) / mates.length }
      : carrier ? { x: carrier.x, y: carrier.y } : d.spot;
    circle(d, d.spot, spec.orbit, spec.speed, dt);
  } else if (d.kind === 'spotter') {
    const prey = liveUnit(d.targetId);
    if (prey) d.spot = { x: prey.x, y: prey.y };
    else if (carrier) d.spot = { x: carrier.x, y: carrier.y };
    circle(d, d.spot, spec.orbit, spec.speed, dt);
  } else if (d.kind === 'loiter') {
    const target = liveUnit(d.targetId ?? -1) ?? spotted(d);
    d.targetId = target?.id ?? null;
    if (target) return !dive(d, target, spec.speed, dt);
    circle(d, d.spot, spec.orbit, spec.speed, dt);
  } else {
    const target = liveUnit(d.targetId), t = target && trackOf(d.team, target);
    const linked = carrier && distance(d, carrier) <= spec.link && !jamming(otherSide(d.team), d);
    if (linked && t?.age === 0 && t.level >= 2) return !dive(d, target, spec.speed, dt);
    if (!carrier) circle(d, d.spot, 30, spec.speed, dt);
    else if (flyTo(d, carrier.x, carrier.y, unitTop(carrier), spec.speed, dt)) { // home again
      const bay = kit(carrier, 'droneBay').find(k => k.id === d.bay);
      if (bay) bay.state.ammo++;
      return false;
    }
  }
  return true;
}

function updateDrones(dt) {
  for (const u of units) if (u.hp > 0) launchDrones(u);
  drones = drones.filter(d => flyDrone(d, dt));
}

// ---- Jammers and point defense -----------------------------------------------------------

function updateDefenses(dt) {
  const rules = MODULE_ROLES.pd;
  for (const u of units) {
    if (u.hp <= 0 || !powered(u)) continue;
    if (u.body && jammerOn(u)) for (const { id } of kit(u, 'jammer')) addHeat(u, 'module', id, MODULE_ROLES.jammer.heat * dt);
    for (const { id, state } of kit(u, 'pd')) {
      if (!state.ammo || missionTime < (state.pdAt ?? 0)) continue;
      const incoming = [...missiles.filter(m => m.wait <= 0), ...drones].filter(t => t.team !== u.team && distance(u, t) <= rules.range)
        .sort((a, b) => distance(u, a) - distance(u, b));
      const target = incoming[0];
      if (!target) continue;
      state.ammo--;
      state.pdAt = missionTime + rules.cooldown;
      if (u.body) addHeat(u, 'module', id, rules.heat);
      const hit = random() < rules.hit;
      beams.push({ team: u.team, from: [u.x, u.y, unitTop(u)], to: [target.x, target.y, target.z], life: 0.08, color: '#fff2c4' });
      emit('intercept', { unit: u, target, hit });
      if (!hit) continue;
      if (target.drone) target.hp -= 20;
      else { missiles = missiles.filter(m => m !== target); explosion(target.x, target.y, 3, target.z, 'air'); }
    }
  }
}
