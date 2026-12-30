// What a mission does once the battle is under way: orders on single spawns, field
// conditions, and scripted events.
//   spawn[5]        { route: [tiles], hull: multiplier, mark: label }
//   mission.field   { sight: multiplier for both sides, aggro: multiplier for enemies, might: enemy hull and guns }
//   mission.events  [{ when, unless, spawns, march, crates, note }]
//     when    { time } | { after: id, delay } | { held: id, share } | { lost: tag, delay }
//     unless  tag of the unit that calls it; destroy that unit first and it never comes
//     march   tile the arrivals head for. A fixed place: arrivals know nothing of the lance.

const DIRECTOR_NOTE = 5; // seconds an event stays on the note strip

// Kept on the first objective so the hot-reload snapshot carries it.
const director = () => objectives[0]?.director;

function fieldStats(stats, team, field) {
  if (!field) return stats;
  const next = { ...stats };
  if (field.sight) {
    if (team === PLAYER) next.sight = stats.sight * field.sight;
    else if (stats.sight) next.sight = stats.sight * field.sight;
    else if (stats.aggro) next.sight = stats.aggro * field.sight;
    else if (stats.range) next.sight = stats.range * field.sight;
  }
  if (field.aggro && team !== PLAYER && stats.aggro) next.aggro = stats.aggro * field.aggro;
  return next;
}

function spawnFoe([type, tx, ty, tag, fit, orders], field = director()?.field) {
  const base = UNIT_TYPES[type];
  const might = field?.might && threatOf(type) ? field.might : 1;
  const hull = (orders?.hull || 1) * might;
  const stats = orders?.hull || might !== 1 ? { ...base, maxHp: Math.round(base.maxHp * hull), ...(might !== 1 && base.damage && { damage: base.damage * might }) } : base;
  const u = spawnUnit(type, type === 'barrel' ? NEUTRAL : ENEMY, spawnPoint(tx, ty),
    { tag, stats, fit: fit && BODIES[type] ? { ...stockFit(type), ...fit } : undefined });
  if (director()?.field) u.stats = fieldStats(u.stats, u.team, director().field);
  if (orders?.mark) u.mark = orders.mark;
  if (orders?.route) { u.route = orders.route.map(t => spawnPoint(...t)); u.leg = 0; u.wanderTimer = 0; }
  return u;
}

function startDirector(mission) {
  if (!mission.events?.length && !mission.field) return;
  objectives[0].director = { field: mission.field, events: (mission.events || []).map(e => ({ ...e, state: 'wait' })), note: null };
  if (mission.field) for (const u of units) u.stats = fieldStats(u.stats, u.team, mission.field);
}

// Next stop of a patrol; home moves with it, so a lost chase ends there.
function patrolStep(u) {
  u.leg = (u.leg + 1) % u.route.length;
  [u.homeX, u.homeY] = u.route[u.leg];
  u.path = findPath(u.x, u.y, u.homeX, u.homeY);
}

const tagStands = tag => units.some(u => u.hp > 0 && u.tag === tag);
const wavesPending = () => !!director()?.events.some(e => e.state === 'wait' && e.spawns?.length && (e.when.time !== undefined || e.since !== undefined));

function eventDue(e) {
  const w = e.when;
  if (w.time !== undefined) return missionTime >= w.time;
  if (w.held) { const o = objectiveById(w.held); return (o.held || 0) >= o.seconds * w.share; }
  if (e.since === undefined) {
    const met = w.after ? objectiveById(w.after)?.status === 'done' : !tagStands(w.lost);
    if (!met) return false;
    e.since = missionTime;
  }
  return missionTime - e.since >= (w.delay || 0);
}

function directorSay(text) { director().note = { text, until: missionTime + DIRECTOR_NOTE }; }
const directorNote = () => { const n = director()?.note; return n && missionTime < n.until ? n.text : ''; };

function updateDirector() {
  const d = director();
  if (!d || winCountdown >= 0) return;
  for (const e of d.events) {
    if (e.state !== 'wait') continue;
    if (e.unless && !tagStands(e.unless)) { e.state = 'cut'; directorSay('Mast down: no reinforcements coming'); continue; }
    if (!eventDue(e)) continue;
    e.state = 'done';
    (e.spawns || []).forEach((row, i) => {
      const u = spawnFoe(row);
      if (!e.march) return;
      const a = i * 2.1;
      [u.homeX, u.homeY] = spawnPoint(clamp(e.march[0] + Math.round(Math.cos(a) * 2), 1, MAP_W - 2), clamp(e.march[1] + Math.round(Math.sin(a) * 2), 1, MAP_H - 2));
      u.path = findPath(u.x, u.y, u.homeX, u.homeY);
    });
    for (const t of e.crates || []) { const [x, y] = spawnPoint(...t); crates.push({ x, y }); }
    if (e.note) directorSay(e.note);
    emit('director', { event: e });
  }
}
