// Objective kinds. A mission objective names one by `type` (see missions.js);
// a new kind is a new entry here, nothing else changes.
//   fields  keys a mission must give it (checked by test/content.test.js)
//   count   targets still standing, shown as progress; optional
//   check   'done' or 'failed' once settled, otherwise null; runs every tick
//   settle  still-open objectives of this kind count as done when the mission is won
//   spots   tiles the map marks while it is open; optional
//   label   progress text in place of the count; optional
// Any objective may also carry:
//   id, after: [ids]  waits, unmarked, until those are done
//   deadline          fails past this many seconds
//   group             one of the group done closes the rest
//   intel: [tiles]    where the briefing says its targets are

const unitsLeft = match => units.filter(u => u.hp > 0 && match(u)).length;
const doneWhenNoneLeft = o => countLeft(o) ? null : 'done';
const tileSpot = ([x, y]) => ({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
const lanceNear = (tile, r = TILE * 1.5) => { const spot = tileSpot(tile); return playerUnits().some(u => distance(u, spot) < r); };
const SECURE_RADIUS = 4 * TILE;
const secureRadius = o => o.radius ?? SECURE_RADIUS;
const isHostile = u => u.team === ENEMY && !!statsOf(u).weapon;

const OBJECTIVE_TYPES = {
  destroy: {
    fields: ['tag'],
    count: o => unitsLeft(u => u.tag === o.tag),
    check: doneWhenNoneLeft,
  },
  destroyAll: {
    fields: ['unitType'],
    count: o => unitsLeft(u => u.team === ENEMY && u.type === o.unitType),
    check: doneWhenNoneLeft,
  },
  reach: {
    fields: ['at'],
    spots: o => [o.at],
    check: o => lanceNear(o.at) ? 'done' : null,
  },
  noLosses: {
    settle: true,
    check: () => playerUnits().length < (typeof lanceSize === 'function' ? lanceSize() : ROSTER.length) ? 'failed' : null,
  },
  time: {
    fields: ['limit'],
    settle: true,
    check: o => missionTime > o.limit ? 'failed' : null,
  },
  // Stay in the zone. The clock stops while an armed enemy mover is inside too.
  secure: {
    fields: ['at', 'seconds'],
    spots: o => [o.at],
    check: (o, dt) => {
      const spot = tileSpot(o.at), r = secureRadius(o);
      o.contested = units.some(u => u.hp > 0 && isHostile(u) && statsOf(u).kind !== 'structure' && distance(u, spot) < r && !disarmed(u));
      if (!o.contested && lanceNear(o.at, r)) o.held = Math.min(o.seconds, (o.held || 0) + dt);
      return (o.held || 0) >= o.seconds ? 'done' : null;
    },
    label: o => o.status !== 'open' ? '' : ` ${Math.floor(100 * (o.held || 0) / o.seconds)}%${o.contested ? ' contested' : ''}`,
  },
  survey: {
    fields: ['points'],
    count: o => o.points.length - (o.seen?.length || 0),
    spots: o => o.points.filter((_, i) => !o.seen?.includes(i)),
    check: o => {
      o.seen ??= [];
      o.points.forEach((p, i) => { if (!o.seen.includes(i) && lanceNear(p, TILE * 2)) o.seen.push(i); });
      return doneWhenNoneLeft(o);
    },
  },
  // The referee ends a duel (duel.js); this is only its line on the screen.
  duel: { check: () => null },
  // Destroy `need` armed hostiles. An emptied field with nothing left to come ends it too.
  cull: {
    fields: ['need'],
    count: o => Math.max(0, o.need - (o.culled || 0)),
    check: o => doneWhenNoneLeft(o) ?? (unitsLeft(isHostile) || wavesPending() ? null : 'done'),
  },
};

on('destroy', ({ unit }) => {
  if (isHostile(unit)) for (const o of objectives) if (o.type === 'cull' && objectiveLive(o)) o.culled = (o.culled || 0) + 1;
});

const countLeft = o => OBJECTIVE_TYPES[o.type].count?.(o) ?? 0;
const objectiveById = id => objectives.find(o => o.id === id);
const objectiveLocked = o => !!o.after && o.after.some(id => objectiveById(id)?.status !== 'done');
const objectiveLive = o => o.status === 'open' && !objectiveLocked(o);
const objectiveSpots = o => objectiveLive(o) ? (OBJECTIVE_TYPES[o.type].spots?.(o) ?? []).map(tileSpot) : [];

function setObjectiveStatus(o, status) {
  o.status = status;
  emit('objective', { objective: o });
  if (status === 'done' && o.group && !o.skipped)
    for (const other of objectives) if (other !== o && other.group === o.group && other.status === 'open') {
      other.skipped = true;
      setObjectiveStatus(other, 'done');
    }
}

// Objectives settle as soon as they can; the win countdown starts once every primary is done.
function updateObjectives(dt = 0) {
  for (const o of objectives) {
    if (o.status !== 'open') continue;
    if (o.deadline && missionTime > o.deadline) { setObjectiveStatus(o, 'failed'); continue; }
    if (objectiveLocked(o)) continue;
    const status = OBJECTIVE_TYPES[o.type].check(o, dt);
    if (status) setObjectiveStatus(o, status);
  }
  if (winCountdown < 0 && objectives.filter(o => o.primary).every(o => o.status === 'done')) winCountdown = 1.2;
}

function settleObjectives() {
  for (const o of objectives) if (o.status === 'open' && OBJECTIVE_TYPES[o.type].settle) setObjectiveStatus(o, 'done');
}
