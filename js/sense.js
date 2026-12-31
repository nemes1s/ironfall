// Detection: sensors read signatures over line of sight and build per-team tracks. A track
// is what a team knows about a unit: { q, level 0..3, x, y, err, age, by, at }.

let tracks = [new Map(), new Map()]; // by team: unit id -> track

// Nothing but rock between tile centres/points a and b; the far tile itself may be rock.
function lineOfSight(a, b) {
  const tx = Math.floor(b[0] / TILE), ty = Math.floor(b[1] / TILE);
  return hasClearPath(a, b, (x, y) => (x === tx && y === ty) || !isRock(x, y));
}

// How far along a → b smoke lets light get, 0..1.
function smokeStop(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], A = dx * dx + dy * dy;
  let stop = 1;
  for (const c of clouds) {
    if (c.kind !== 'smoke') continue;
    const fx = a[0] - c.x, fy = a[1] - c.y, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - COUNTERMEASURES.smoke.radius ** 2;
    if (C < 0) return 0;
    const disc = B * B - 4 * A * C, t = disc < 0 ? 1 : (-B - Math.sqrt(disc)) / (2 * A);
    if (t >= 0 && t < stop) stop = t;
  }
  return stop;
}
// Line of sight for light (optics, infrared, lasers): smoke blocks it too.
const sightThrough = (a, b) => smokeStop(a, b) === 1 && lineOfSight(a, b);
const LIGHT = { visual: true, thermal: true }; // channels smoke blocks

const inChaff = u => clouds.some(c => c.kind === 'chaff' && distance(c, u) < COUNTERMEASURES.chaff.radius);

const heatUnits = u => !u.body ? 0 : ['part', 'module'].reduce((sum, kind) =>
  sum + Object.entries(nodesOf(u, kind)).reduce((s, [id, n]) => s + n.heat * heatCapacity(u, kind, id), 0), 0);

// Sensors that work: a mech with its sensor module gone or out has plain optics only, and
// one running silent keeps its radar off.
const sensorsOf = u => {
  const sensor = u.body && modulesWith(u, 'sensor')[0];
  const fitted = (sensor && moduleOf(u, sensor).sensors) || statsOf(u).sensors || [], broken = u.body && sightScale(u) < 1;
  return fitted.filter(k => (!broken || k === 'optics') && !(u.silent && SENSORS[k].emits));
};
const emits = u => sensorsOf(u).some(k => SENSORS[k].emits) || jammerOn(u);

// How strongly `u` shows on a channel.
function signature(u, channel) {
  return fieldZone ? bareSignature(u, channel) * fieldHide(u, channel) : bareSignature(u, channel);
}
function bareSignature(u, channel) {
  const s = statsOf(u), flash = missionTime - (u.firedAt ?? -Infinity) < SIGNATURE.flash.time;
  if (channel === 'visual') return s.size / SIGNATURE.size * (1 + SIGNATURE.moving * u.moveBlend) * (u.silent ? SIGNATURE.silent.visual : 1)
    * (terrain[tileIndexOf(u)] === TERRAIN.SCRUB ? SIGNATURE.scrub : 1) + (flash ? SIGNATURE.flash.visual : 0);
  if (channel === 'thermal') return SIGNATURE.idle[s.kind] + heatUnits(u) / SIGNATURE.thermalUnits + (flash ? SIGNATURE.flash.thermal : 0);
  if (channel === 'radar') return SIGNATURE.radar[s.kind] * (inChaff(u) ? CLUTTER : 1) * (jamming(u.team, u) ? JAMMED : 1);
  return emits(u) ? SIGNATURE.emitter : 0;
}

// What `observers` make of `u`: the best reading, where it was read from, and which of
// them identify it on their own. `only`: with these sensors.
function readSignal(observers, u, only = null) {
  let score = 0, capped = 0, by = null, aerial = false;
  const seers = [];
  for (const o of observers) {
    const d = Math.max(1, distance(o, u));
    let sight = null, own = 0; // line of sight, worked out once and only if needed
    const drone = o.drone && DRONES[o.kind], stats = drone || statsOf(o);
    for (const kind of drone ? drone.sensors : sensorsOf(o)) {
      if (only && !only.includes(kind)) continue;
      const sensor = SENSORS[kind];
      const range = sensor.range ?? (stats.sight ?? stats.aggro ?? stats.range ?? 0) * (drone ? 1 : sightScale(o));
      const s = signature(u, sensor.channel) * (range / d) ** 2;
      if (s < DETECT.contact || s <= (sensor.contactOnly ? capped : own)) continue;
      if (!(sight ??= !!drone || lineOfSight([o.x, o.y], [u.x, u.y]))) break; // drones look down over rock
      if (LIGHT[sensor.channel] && smokeStop([o.x, o.y], [u.x, u.y]) < 1) continue;
      if (sensor.contactOnly) { capped = s; if (!by) { by = [o.x, o.y]; aerial = drone ? o.id : false; } }
      else own = s;
    }
    if (own >= DETECT.identified) seers.push(o.id);
    if (own > score) { score = own; by = [o.x, o.y]; aerial = drone ? o.id : false; }
  }
  return { score: Math.max(score, Math.min(capped, DETECT.identified - 0.01)), by, seers, aerial };
}

const trackLevel = q => q >= DETECT.tracked ? 3 : q >= DETECT.identified ? 2 : q >= DETECT.contact ? 1 : 0;

// One sensor sweep for `team`, every DETECT.step seconds. `instant` skips the build-up.
// The player also tracks neutral objects, as both sides of a duel do; the enemy only the lance.
// In a duel it takes sight of the ground: what radar makes of the fog is much less (duelSweep).
function updateSenses(team = PLAYER, instant = false) {
  const observers = [...units.filter(o => o.team === team && o.hp > 0), ...drones.filter(d => d.team === team)], table = tracks[team], alive = new Set();
  for (const u of units) {
    if (u.team === team || u.hp <= 0 || (team === ENEMY && u.team !== PLAYER && !duel)) continue;
    alive.add(u.id);
    const { score, by, seers, aerial } = readSignal(duel && !inView(team, u) ? [] : observers, u);
    let t = table.get(u.id);
    if (score >= DETECT.contact) {
      if (!t) table.set(u.id, t = { q: 0 });
      t.q = instant ? score : t.q + (score - t.q) * (score > t.q ? DETECT.rise : DETECT.fall);
      Object.assign(t, { x: u.x, y: u.y, age: 0, by, at: [u.x, u.y], seers, aerial });
    } else if (t) {
      t.q *= 1 - DETECT.fall;
      t.age += DETECT.step;
      t.seers = seers;
      if (t.age > DETECT.memory) { table.delete(u.id); continue; }
    } else continue;
    t.level = trackLevel(t.q);
    t.err = t.age ? DETECT.err + DETECT.drift * t.age : t.level >= 2 ? 0 : DETECT.err;
  }
  for (const id of table.keys()) if (!alive.has(id)) table.delete(id);
}

// Being shot at gives the shooter away: at least a contact where it fired from.
function reveal(team, u) {
  const t = tracks[team].get(u.id);
  if (t && t.age === 0 && t.level >= 2) return;
  tracks[team].set(u.id, { q: Math.max(DETECT.contact, t?.q ?? 0), level: Math.max(1, t?.level ?? 0),
    x: u.x, y: u.y, err: DETECT.err, age: DETECT.step, by: [u.x, u.y], at: [u.x, u.y], seers: [] });
}

// The enemy datalink reaches ALERT_RADIUS, or everywhere while a relay stands.
const datalinkReach = (team = ENEMY) => units.some(u => u.team === team && u.type === 'relay' && u.hp > 0)
  || drones.some(d => d.team === team && d.kind === 'relay' && d.hp > 0) ? Infinity : ALERT_RADIUS;

const trackOf = (team, u) => tracks[team].get(u.id);

// The player sees own units, identified units its sensors hold right now, and structures
// once discovered. An enemy unit (`from`) sees what it identifies itself, or what one in
// datalink reach does. In a duel both sides see the way the player does.
function canSee(team, u, from) {
  if (team === PLAYER || duel) {
    if (u.team === team) return true;
    if (statsOf(u).kind === 'structure' && fogOf(team).explored[tileIndexOf(u)] === 1) return true;
    const t = trackOf(team, u);
    return !!t && t.level >= 2 && t.age === 0;
  }
  const t = trackOf(team, u);
  if (!t || t.age !== 0 || t.level < 2) return false;
  const reach = datalinkReach();
  const eye = id => liveUnit(id) || drones.find(d => d.id === id);
  return t.seers.some(id => id === from.id || (o => o && distance(from, o) < reach)(eye(id)));
}

// What a side knows of enemies it can't see now: blips at the last known spot. In a duel the
// page is told them (duel-client.js).
const contacts = (team = PLAYER) => duelBlips ?? [...tracks[team]].flatMap(([id, t]) => {
  const u = liveUnit(id);
  return u && u.team === otherSide(team) && !canSee(team, u) ? [{ id, ...t }] : [];
});
