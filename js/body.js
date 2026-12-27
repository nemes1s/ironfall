// Mech bodies in battle: where hits land, what they break. Chassis data lives in bodies.js;
// fitted module definitions are built from ITEMS and stored on `u.body.defs`.
//   parts:   id -> { hp, max, heat, state: 'ok' | 'destroyed' | 'severed' }
//   modules: id -> { hp, max, heat, hot }
//   defs:    id -> fitted item + mount (part, muzzle, role, …)

const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v, k)]));

// Stock spawn clones the chassis table so a test that patches BODIES.modules still
// lands on the new unit. A named fit is built from ITEMS instead.
const cloneModules = type => Object.fromEntries(Object.entries(BODIES[type].modules).map(([id, m]) => [id, { ...m }]));

function buildBody(type, stats, fit) {
  const def = BODIES[type], mods = fit ? modulesFromFit(type, fit) : cloneModules(type);
  const node = d => ({ hp: d.hp * stats.maxHp, max: d.hp * stats.maxHp, heat: 0 });
  return {
    parts: mapValues(def.parts, d => ({ ...node(d), state: 'ok', armor: { ...d.armor } })),
    defs: mods,
    modules: mapValues(mods, d => ({ ...node(d), hot: false, ...(d.ammo && { ammo: d.ammo }), ...(d.fuel != null && { fuel: d.fuel }) })),
  };
}

// Which side of the torso `from` is on. Torso frame: x forward, y to the left.
function sideOf(u, from) {
  if (!from || Math.hypot(from.x - u.x, from.y - u.y) < 1) return SIDES[Math.floor(random() * 4)];
  const rel = turnToward(0, Math.atan2(from.y - u.y, from.x - u.x) - u.torso, 9); // −π..π
  const quarter = Math.round(rel / (PI / 2));
  return SIDES[(quarter + 4) % 4];
}

// A random attached part, weighted by how much of it shows on that side.
function pickPart(u, side) {
  const parts = BODIES[u.type].parts, body = u.body.parts;
  const choices = Object.keys(parts).filter(id => body[id].state !== 'severed' && parts[id].faces[side] > 0);
  let roll = random() * choices.reduce((sum, id) => sum + parts[id].faces[side], 0);
  for (const id of choices) if ((roll -= parts[id].faces[side]) < 0) return id;
  return choices.at(-1);
}

const liveModules = (u, partId) => Object.keys(modulesOf(u)).filter(id => moduleOf(u, id).part === partId && u.body.modules[id].hp > 0);

// Sometimes the hit reaches a live module inside the part. EM finds electronics more easily;
// `factor` scales the rest of the chance.
function pickModule(u, partId, types, factor = 1) {
  if (u.body.parts[partId].state !== 'ok') return null;
  const inside = liveModules(u, partId);
  if (!inside.length || random() >= MODULE_HIT * (factor + (types.em || 0))) return null;
  return inside[Math.floor(random() * inside.length)];
}

const resisted = (amount, types, resist = {}) =>
  DAMAGE_TYPES.reduce((sum, t) => sum + amount * (types[t] || 0) * (1 - (resist[t] || 0)), 0);

// Deals `amount` (before resistances) to one part, or to a module inside it. What a node can't
// absorb carries on: module -> its part -> the part's parent. The thermal share that gets
// through heats the node struck first, unless `heats` is off (burning from its own heat).
// Returns what was hit.
function applyHit(u, partId, moduleId, amount, types, heats = true) {
  const def = BODIES[u.type], body = u.body, mods = modulesOf(u);
  while (body.parts[partId].state !== 'ok' && def.parts[partId].parent) partId = def.parts[partId].parent;
  const hit = { part: partId, module: moduleId };
  // Measured before this hit's own heat. `heats` off is the reactor burning itself: no breach.
  const core = moduleId && mods[moduleId].role === 'reactor' ? body.modules[moduleId] : null;
  const breach = heats && !!core && core.hp > 0 && (core.hot || core.heat >= HEAT.restart);
  if (heats && types.thermal) {
    const resist = moduleId ? mods[moduleId].resist ?? MODULE_RESIST : def.parts[partId].resist;
    addHeat(u, moduleId ? 'module' : 'part', moduleId || partId, amount * types.thermal * (1 - (resist.thermal || 0)) * HEAT.fromThermal);
  }
  let left = 1, lost = false; // share of `amount` still to absorb
  if (moduleId) {
    const m = body.modules[moduleId], dealt = resisted(amount, types, mods[moduleId].resist ?? MODULE_RESIST);
    if (dealt > 0) {
      left = Math.max(0, dealt - m.hp) / dealt;
      m.hp = Math.max(0, m.hp - dealt);
      lost = !m.hp;
      if (lost) emit('moduleLost', { unit: u, module: moduleId });
    } else left = 0;
  }
  for (let id = partId; id && left > 0; id = def.parts[id].parent) {
    const part = body.parts[id], dealt = resisted(amount * left, types, def.parts[id].resist);
    if (part.state !== 'ok' || dealt <= 0) break;
    const excess = Math.max(0, dealt - part.hp);
    part.hp = Math.max(0, part.hp - dealt);
    if (!part.hp) loseLimb(u, id, excess / part.max);
    left *= excess / dealt;
  }
  if (lost) cookOff(u, moduleId);
  if (breach) reactorBreach(u, moduleId);
  return hit;
}

// Sets the card flashing and tells listeners.
function flagCrit(u, kind, part, module) {
  u.body.parts[part].critAt = missionTime;
  sparks(u.x, u.y, unitTop(u) * 0.6, 8, '#fff27a');
  emit('crit', { unit: u, kind, part, module });
}

// A destroyed ammo-fed gun explodes in its part, unless the part (and the ammo) flew off.
function cookOff(u, moduleId) {
  const def = moduleOf(u, moduleId), m = u.body.modules[moduleId], { part } = def;
  const k = def.role === 'weapon' ? WEAPONS[def.kind ?? statsOf(u).weapon].cookoff : def.role === 'launcher' && m.ammo ? def.cookoff : 0;
  if (!k || u.body.parts[part].state === 'severed') return;
  if (m.ammo) m.ammo = 0;
  flagCrit(u, 'cookoff', part, moduleId);
  applyHit(u, part, null, u.body.modules[moduleId].max * k, { kinetic: 0.5, thermal: 0.5 });
}

function reactorBreach(u, moduleId) {
  const { part } = moduleOf(u, moduleId), reactor = u.body.modules[moduleId];
  flagCrit(u, 'breach', part, moduleId);
  u.body.parts[part].heat += reactor.heat * CRIT.breach.heat;
  applyHit(u, part, null, reactor.max * CRIT.breach.damage, { thermal: 1 });
}

// A part at 0 hp is destroyed; a severable one may tear off, more likely the harder it was hit.
function loseLimb(u, partId, overkill) {
  if (BODIES[u.type].parts[partId].severable && random() < SEVER.base + SEVER.overkill * overkill) severPart(u, partId);
  else {
    u.body.parts[partId].state = 'destroyed';
    emit('partLost', { unit: u, part: partId, severed: false });
  }
}

function severPart(u, partId) {
  const part = u.body.parts[partId];
  part.hp = 0;
  part.state = 'severed';
  spawnDebris(u, partId);
  emit('partLost', { unit: u, part: partId, severed: true });
}

// ---- Debris ------------------------------------------------------------------------
// { type, part, team, x, y, z, vx, vy, vz, yaw, spin, age, settled }. Pure show: nothing
// collides with it. Physics runs on the seeded random(), so replays stay identical.
let debris = [];

function spawnDebris(u, partId) {
  const def = BODIES[u.type].parts[partId], size = statsOf(u).size;
  const yaw = def.onHull ? u.heading : u.torso, f = frame([u.x, u.y, 0], yaw);
  let [x, y, z] = frameToWorld(f, vScale(def.at, size));
  if (!isWalkableAt(x, y)) { x = u.x; y = u.y; } // a mech hugging rock: start from its middle
  // Out to the part's own side (forward/back for the torso), give or take.
  const out = Math.atan2(def.at[1] || 0, def.at[1] ? 0 : -1) + yaw + jitter(1.2);
  const speed = DEBRIS.launch[0] + random() * (DEBRIS.launch[1] - DEBRIS.launch[0]);
  debris.push({
    type: u.type, part: partId, team: u.team, x, y, z,
    vx: Math.cos(out) * speed, vy: Math.sin(out) * speed, vz: DEBRIS.lift[0] + random() * (DEBRIS.lift[1] - DEBRIS.lift[0]),
    yaw, spin: jitter(2 * DEBRIS.spin), age: 0, settled: false,
  });
  if (debris.length > DEBRIS.max) {
    const old = debris.findIndex(d => d.settled);
    debris.splice(old < 0 ? 0 : old, 1);
  }
}

const solidAt = (x, y) => x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H || isRock(Math.floor(x / TILE), Math.floor(y / TILE));

function updateDebris(dt) {
  for (const d of debris) {
    if (d.settled) continue;
    if ((d.age += dt) >= DEBRIS.grace) {
      Object.assign(d, { z: 0, vx: 0, vy: 0, vz: 0, spin: 0, settled: true });
      continue;
    }
    // Walls: bounce back off whichever axis ran into rock or the map edge.
    if (solidAt(d.x + d.vx * dt, d.y)) d.vx *= -DEBRIS.bounce;
    if (solidAt(d.x, d.y + d.vy * dt)) d.vy *= -DEBRIS.bounce;
    if (!solidAt(d.x + d.vx * dt, d.y + d.vy * dt)) { d.x += d.vx * dt; d.y += d.vy * dt; }
    d.vz -= DEBRIS.gravity * dt;
    d.z += d.vz * dt;
    if (d.z < 0) { // ground: bounce lower each time, skid, spin down
      d.z = 0; d.vz *= -DEBRIS.bounce;
      d.vx *= 0.6; d.vy *= 0.6; d.spin *= 0.6;
    }
    d.yaw += d.spin * dt;
  }
}

function hitBody(u, amount, types, from) {
  const partId = pickPart(u, sideOf(u, from));
  return applyHit(u, partId, pickModule(u, partId, types), amount, types);
}

// A weapon hit against armor: a round traced along `ray`, or one landing from `from` (on `face`
// if given). A traced round with penetration to spare carries on through the parts behind.
// Returns how it fared where it first struck, { face, pen, part?, module? }, with `amount` dealt
// in all and `through`: { amount, pen } of a round that came out the other side.
function strike(u, amount, types, { ray, from, face, pen, sure }) {
  const parts = u.body && BODIES[u.type].parts;
  let hits;
  if (ray) hits = u.body ? raycastBody(u, ray.origin, ray.dir) : [hullHit(u, ray)];
  else {
    const side = sideOf(u, from);
    hits = [{ part: u.body && pickPart(u, side), face: face ?? side, cosine: 1 }];
  }
  const kinetic = types.kinetic || 0, thermal = types.thermal || 0, em = types.em || 0, done = new Set();
  let left = amount, dealt = 0, first = null;
  for (const hit of hits) {
    let part = hit.part;
    if (u.body) while (u.body.parts[part].state !== 'ok' && parts[part].parent) part = parts[part].parent;
    if (done.has(part)) continue;
    done.add(part);
    const plates = u.body ? u.body.parts[part].armor : u.armor, plate = hit.face === 'left' || hit.face === 'right' ? 'side' : hit.face;
    const depth = !ray || hit.graze ? Infinity : u.body ? parts[part].depth : statsOf(u).depth;
    const { outcome, scale, rest } = resolvePen(pen, plates?.[plate] ?? 0, hit.cosine, depth);
    if (plates) plates[plate] = Math.max(0, plates[plate] - left * (kinetic * ARMOR.ablate.kinetic + thermal * ARMOR.ablate.thermal));
    const through = { kinetic: kinetic * scale, thermal: thermal * scale, em: outcome === 'overpen' ? em * scale : em };
    let struck = {};
    if (u.body) {
      const inside = hit.core && outcome !== 'bounce' && part === hit.part ? liveModules(u, part) : [];
      const module = inside.length ? inside[Math.floor(random() * inside.length)]
        : pickModule(u, part, types, sure ? 1 / MODULE_HIT : outcome === 'bounce' ? 0 : outcome === 'partial' ? 1 : ARMOR.moduleOnPen);
      if (inside.length) flagCrit(u, 'weakspot', part, module);
      if (!module) through.em *= ARMOR.emStructure;
      struck = applyHit(u, part, module, left, through);
    } else {
      through.em *= ARMOR.emStructure;
      u.hp -= left * (through.kinetic + through.thermal + through.em);
    }
    dealt += left * (through.kinetic + through.thermal + through.em);
    first ??= { ...struck, face: hit.face, pen: outcome };
    if (outcome !== 'overpen') return { ...first, amount: dealt, through: null };
    left *= 1 - scale;
    pen = rest;
  }
  return { ...first, amount: dealt, through: { amount: left, pen } };
}

// ---- What still works ------------------------------------------------------------

function isWorking(u, moduleId) {
  const m = u.body.modules[moduleId];
  return m.hp > 0 && !m.hot && !(m.jammed > 0) && u.body.parts[moduleOf(u, moduleId).part].state === 'ok';
}
const modulesWith = (u, role) => Object.keys(modulesOf(u)).filter(id => moduleOf(u, id).role === role);
const powered = u => !u.body || isWorking(u, 'reactor');

// Weapon modules that can fire now, in muzzle order. One that would pass `HEAT.hold` with its
// next shot waits, unless the mech's heat override is on.
const readyWeapons = u => powered(u) ? modulesWith(u, 'weapon').filter(id => isWorking(u, id) && (u.heatOverride || belowHold(u, id))) : [];
const belowHold = (u, id) => u.body.modules[id].heat + moduleOf(u, id).heat / HEAT.capacity.module <= HEAT.hold * HEAT.limit;

// For good: no actuator left alive on an intact leg (an overheated reactor passes).
const stranded = u => !!u.body && !modulesWith(u, 'actuator').some(id => u.body.modules[id].hp > 0 && u.body.parts[moduleOf(u, id).part].state === 'ok');

// Every gun and loaded pod destroyed or gone. A crate repairs destroyed ones; severed stay gone.
const gunParts = u => [...modulesWith(u, 'weapon'), ...modulesWith(u, 'launcher').filter(id => u.body.modules[id].ammo)].map(id => ({ id, part: u.body.parts[moduleOf(u, id).part] }));
const disarmed = u => !!u.body && !gunParts(u).some(({ id, part }) => u.body.modules[id].hp > 0 && part.state === 'ok');
const rearmable = u => gunParts(u).some(({ part }) => part.state !== 'severed');

function mobility(u) {
  if (!u.body) return 1;
  if (!powered(u)) return 0;
  const legs = modulesWith(u, 'actuator'), working = legs.filter(id => isWorking(u, id)).length;
  return working === legs.length ? 1 : working ? MODULE_ROLES.actuator.limp : 0;
}

function sightScale(u) {
  if (!u.body) return 1;
  const eyes = modulesWith(u, 'sensor');
  return !eyes.length || eyes.some(id => isWorking(u, id)) ? 1 : MODULE_ROLES.sensor.without;
}

// A repair crate: every attached part and module gets back `share` of its max, broken ones too.
function repairBody(u, share) {
  const b = u.body;
  for (const [id, part] of Object.entries(b.parts)) {
    if (part.state === 'severed') continue;
    part.hp = Math.min(part.max, part.hp + part.max * share);
    part.state = 'ok';
  }
  for (const [id, m] of Object.entries(b.modules))
    if (b.parts[moduleOf(u, id).part].state !== 'severed') m.hp = Math.min(m.max, m.hp + m.max * share);
  syncHp(u);
}

// u.hp is how close the mech is to death: the weaker of its torso and its reactor.
function syncHp(u) {
  const { parts: { torso }, modules: { reactor } } = u.body;
  const alive = torso.state === 'ok' && torso.hp > 0 && reactor.hp > 0;
  u.hp = alive ? statsOf(u).maxHp * Math.min(torso.hp / torso.max, reactor.hp / reactor.max) : 0;
}
