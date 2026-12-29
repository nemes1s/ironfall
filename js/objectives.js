// Objective kinds. A mission objective names one by `type` (see missions.js);
// a new kind is a new entry here, nothing else changes.
//   fields  keys a mission must give it (checked by test/content.test.js)
//   count   targets still standing, shown as progress; optional
//   spot    the place to mark on the ground and minimap while open, or null; optional
//   check   'done' or 'failed' once settled, otherwise null; runs every tick
//   settle  still-open objectives of this kind count as done when the mission is won

const unitsLeft = match => units.filter(u => u.hp > 0 && match(u)).length;
const tileCentre = ([x, y]) => ({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
const doneWhenNoneLeft = o => countLeft(o) ? null : 'done';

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
    spot: o => tileCentre(o.at),
    check: o => {
      const spot = tileCentre(o.at);
      return playerUnits().some(u => distance(u, spot) < TILE * 1.5) ? 'done' : null;
    },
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
};

const countLeft = o => OBJECTIVE_TYPES[o.type].count?.(o) ?? 0;

function setObjectiveStatus(o, status) {
  o.status = status;
  emit('objective', { objective: o });
}

// Objectives settle as soon as they can; the win countdown starts once every primary is done.
function updateObjectives() {
  for (const o of objectives) {
    if (o.status !== 'open') continue;
    const status = OBJECTIVE_TYPES[o.type].check(o);
    if (status) setObjectiveStatus(o, status);
  }
  if (winCountdown < 0 && objectives.filter(o => o.primary).every(o => o.status === 'done')) winCountdown = 1.2;
}

function settleObjectives() {
  for (const o of objectives) if (o.status === 'open' && OBJECTIVE_TYPES[o.type].settle) setObjectiveStatus(o, 'done');
}
