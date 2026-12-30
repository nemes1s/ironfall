// Enemy tactics in three layers over thinkEnemy (game.js): unit roles, squads, a commander.
// Tier 0 leaves the legacy chase alone; 1 adds roles; 2 adds squads and the commander.
// State is plain data: `u.tac` on each mover, `objectives[0].tactics` for the side.
// What the enemy knows of the lance comes from tracks[ENEMY] only.

const TACTICS_TIERS = {
  risk: { low: 0, mid: 1, high: 2 },
  campaign: { 'Landfall': 1, 'Dry Crossing': 2, 'Iron Gate': 2 },
  off: ['easy'], // difficulties that always play tier 0
};

const TACTICS = {
  think: 1, commit: 2,          // s between one unit's decisions; s a move is kept
  paths: 8, burst: 3,           // findPath calls per second, and at once
  squadGap: 230, squadMax: 5,   // px between spawns of one squad
  command: 4, squadTick: 1,     // s between commander and squad decisions
  shared: 90,                   // px closer the squad's target looks
  spread: 0.45,                 // rad between squadmates' firing slots
  wait: 3, waitGap: 1.5,        // s the lead waits at most; s ahead that counts as early
  flank: 1.5, flankTime: 14,    // rad round from the squad's front; s before a flanker gives up
  regroup: 6, regroupBack: 160, // s a broken squad falls back; px
  broken: 0.5,                  // share lost that breaks a squad
  hurt: 0.3, cover: 4, coverRest: 30, // hull share; s behind rock; s before the next time
  finish: 0.35,                 // target hull share at which an ace overrides heat
  aces: ['Ace', 'Commander', 'Veteran'],
  guardLeash: 1.5,              // × aggro, measured from the post
  assaultLeash: 3.2,
  spring: 190,                  // px at which an ambush opens fire
  investigate: 800, reinforce: 650, reinforcers: 1,
  keyKites: 2,                  // times a primary target may back off by role
  lastFew: 2,                   // this few left of a cull or destroyAll stop hiding
  call: 1.8, callGap: 2.5,      // s a callout shows; s between callouts
};

// Callouts over visible enemies, drawn through cmCalls (marks.js).
const TACTICS_CALLS = {
  tacFlank: 'FLANK', tacFallBack: 'FALL BACK', tacAmbush: 'AMBUSH', tacCover: 'TAKE COVER',
  tacRegroup: 'REGROUP', tacReinforce: 'REINFORCE', tacAssault: 'ASSAULT', tacOverride: 'OVERRIDE',
  tacSearch: 'SEARCH',
};

// Personality. Multipliers on the defaults; `pace` < 1 advances in bounds with halts.
const TACTICS_TEMPER = { guard: 1, patrol: 1, ambush: 0.6, assault: 0.3, investigate: 1, reinforce: 1, flank: 1, retreat: 1, pace: 1, range: 1, wait: 1 };
const TACTICS_DOCTRINES = {
  line: {},
  swarm: { flank: 1.5, patrol: 1.4, assault: 1.6, retreat: 1.1, guard: 0.7 },
  hammer: { flank: 0.6, assault: 1.5, retreat: 0.7, wait: 1.3, range: 0.95 },
  standoff: { guard: 1.4, assault: 0.5, retreat: 1.3, range: 1.05, flank: 0.7 },
};
const TACTICS_FACTIONS = {
  empire: { guard: 1.5, reinforce: 1.5, wait: 1.3 },
  covenant: { assault: 1.8, ambush: 1.4, retreat: 0.6 },
  kade: { pace: 0.6, flank: 0.3, wait: 1.6, guard: 1.3, retreat: 0.8 },       // slow line advance
  vesper: { ambush: 4, flank: 1.5, guard: 0.6, retreat: 1.2 },                 // ambush
  brannoc: { retreat: 0.3, assault: 1.8, range: 0.9 },                         // rarely retreats
  orun: { investigate: 1.6, reinforce: 1.4, patrol: 1.3 },
  sablewake: { ambush: 2.5, flank: 1.4, retreat: 1.2 },
  meridian: { guard: 1.5, investigate: 1.5, range: 1.05 },
  ilex: { guard: 1.8, assault: 0.5 },
  quill: { retreat: 1.4, reinforce: 0.8, flank: 1.1 },
  hale: { guard: 2, pace: 0.75, assault: 0.5 },
  nacre: { retreat: 1.3, patrol: 1.2 },
  cinder: { assault: 1.7, retreat: 0.6 },
  riven: { wait: 0.5, reinforce: 0.6, flank: 1.2 },
  glasswater: { guard: 1.3, retreat: 1.2 },
  ash: { retreat: 1.3, ambush: 1.3 },
  redwake: { flank: 1.6, patrol: 1.4, assault: 1.4 },
  survey: { investigate: 1.8, patrol: 1.4, retreat: 1.3 },
  pilgrim: { guard: 1.6, retreat: 0.7 },
  reef: { assault: 1.5, flank: 1.3, wait: 0.7 },
  debt: { guard: 1.3, pace: 0.85 },
  unsworn: { flank: 1.2, retreat: 1.1 },
};

function tacticsTemper({ doctrine, foe }) {
  const out = { ...TACTICS_TEMPER };
  for (const row of [TACTICS_DOCTRINES[doctrine], TACTICS_FACTIONS[foe]])
    for (const k in row || {}) out[k] *= row[k];
  return out;
}

// ---- State -----------------------------------------------------------------------

const tactics = () => objectives[0]?.tactics;
const tacticsTier = () => {
  const t = tactics();
  return t && !TACTICS_TIERS.off.includes(battleDifficulty ?? option('difficulty')) ? t.tier : 0;
};

on('missionStart', ({ mission }) => {
  if (!objectives[0] || mission === TOUR || (typeof mode !== 'undefined' && mode === 'tour')) return;
  const tier = mission.risk ? TACTICS_TIERS.risk[mission.risk] ?? 0 : TACTICS_TIERS.campaign[mission.name] ?? 0;
  if (!tier) return;
  const held = typeof mode !== 'undefined' && mode === 'run' ? campaign?.contract : null; // older saves carry no `foe`
  const foe = mission.foe ?? (held?.mission === mission ? held.enemy : null);
  const [x, y] = spawnPoint(...mission.start[0]);
  objectives[0].tactics = {
    tier, temper: tacticsTemper({ doctrine: mission.doctrine, foe }),
    drop: { x, y }, last: null, squads: [], next: 0, squadAt: 0, callAt: 0,
    budget: TACTICS.burst, budgetAt: 0, lastStand: false, stood: false,
  };
});

on('fire', ({ unit }) => { if (unit.tac) unit.tac.shots++; });
on('damage', ({ target, source }) => { if (target.tac && source?.team === PLAYER) target.tac.hitAt = missionTime; });
on('director', ({ event }) => {
  if (!tactics() || !event.spawns?.length) return;
  for (const u of units) if (tacticsMover(u) && !u.tac && u.id >= nextId - event.spawns.length) tacticsEnlistOne(u).wave = true;
  tacticsEnlist();
});

const tacticsMover = u => u.team === ENEMY && u.hp > 0 && !!statsOf(u).weapon && statsOf(u).kind !== 'structure';
const tacticsAggro = u => statsOf(u).aggro ?? statsOf(u).sight ?? 260;
const tacticsShare = u => u.hp / statsOf(u).maxHp;
const tacticsAngle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const tacticsTurn = a => ((a % (2 * PI)) + 3 * PI) % (2 * PI) - PI;
const tacticsAt = (o, a, r) => ({ x: clamp(o.x + Math.cos(a) * r, 16, WORLD_W - 16), y: clamp(o.y + Math.sin(a) * r, 16, WORLD_H - 16) });
const tacticsLos = (a, b) => lineOfSight([a.x, a.y], [b.x, b.y]);
const tacticsFresh = t => !!t && t.age === 0 && t.level >= 2;

// A walkable spot at or near `p`, or null.
function tacticsGround(p) {
  if (isWalkableAt(p.x, p.y)) return { x: p.x, y: p.y };
  const t = nearestWalkable(Math.floor(p.x / TILE), Math.floor(p.y / TILE));
  return t ? { x: (t[0] + 0.5) * TILE, y: (t[1] + 0.5) * TILE } : null;
}

function tacticsCall(u, kind, force = false) {
  const t = tactics();
  if (!u || !t || (!force && missionTime < t.callAt)) return;
  t.callAt = missionTime + TACTICS.callGap;
  emit('tactics', { unit: u, kind });
}

// ---- Roles -----------------------------------------------------------------------

const tacticsGear = (u, role) => u.body ? modulesWith(u, role).map(id => moduleOf(u, id)) : statsOf(u).gear?.[role] ? [statsOf(u).gear[role]] : [];

// First rule that fits names the role.
const TACTICS_ROLE_RULES = [
  ['jammer', (s, u) => tacticsGear(u, 'jammer').length > 0],
  ['artillery', s => !!s.splash],
  ['missile', (s, u) => tacticsGear(u, 'launcher').length > 0 && s.damage / s.reload < 8],
  ['sniper', s => s.range >= 250],
  ['skirmisher', s => s.speed >= 65 && s.maxHp < 250],
  ['brawler', () => true],
];
const tacticsRole = u => TACTICS_ROLE_RULES.find(([, fits]) => fits(statsOf(u), u))[0];
const tacticsFragile = u => ['sniper', 'artillery', 'missile', 'jammer'].includes(u.tac?.role);

function tacticsEnlistOne(u) {
  return u.tac ??= {
    role: tacticsRole(u), mode: 'idle', next: 0, until: 0, goal: null, squad: -1, slot: 0,
    side: u.id % 2 ? 1 : -1, shots: 0, phase: 'close', phaseAt: 0, falls: 0, coverAt: 0, hitAt: -99,
    smoked: false, wave: false, kites: 0, target: -1, seen: false,
    key: !!u.tag && objectives.some(o => o.primary && o.type === 'destroy' && o.tag === u.tag),
  };
}

// ---- Movement --------------------------------------------------------------------

// Walks to `p`. Straight lines are free; routed ones spend from the shared budget.
// False if the budget is spent and the caller should ask again.
function tacticsGo(u, p) {
  if (!p) return true;
  const goal = tacticsGround(p);
  if (!goal) return true;
  const tac = u.tac, end = u.path.at(-1);
  if (Math.hypot(goal.x - u.x, goal.y - u.y) < 10) { u.path = []; tac.goal = goal; return true; }
  if (end && Math.hypot(end[0] - goal.x, end[1] - goal.y) < 28) { tac.goal = goal; return true; }
  const a = [u.x, u.y], b = [goal.x, goal.y];
  if (hasClearPath(a, b) && clearOfStructures(a, b)) { u.path = [b]; tac.goal = goal; return true; }
  const t = tactics();
  t.budget = Math.min(TACTICS.burst, t.budget + (missionTime - t.budgetAt) * TACTICS.paths);
  t.budgetAt = missionTime;
  if (t.budget < 1) return false;
  t.budget -= 1;
  u.path = findPath(u.x, u.y, goal.x, goal.y);
  tac.goal = goal;
  return true;
}
function tacticsHalt(u) { if (!dodging(u)) u.path = []; u.tac.goal = null; }

// Commits to a move (or a halt when `p` is null).
function tacticsDo(u, mode, p, commit = TACTICS.commit) {
  const tac = u.tac;
  if (p && !tacticsGo(u, p)) { tac.next = missionTime + 0.25; return false; }
  if (!p) tacticsHalt(u);
  tac.mode = mode;
  tac.until = missionTime + commit;
  return true;
}

// A spot `r` from `at` near bearing `a` with a clear line to `at`.
function tacticsFiringSpot(u, at, a, r) {
  for (const off of [0, 0.3, -0.3, 0.6, -0.6, 1, -1]) {
    const p = tacticsAt(at, a + off * u.tac.side, r);
    if (isWalkableAt(p.x, p.y) && (statsOf(u).splash || tacticsLos(p, at))) return p;
  }
  return null;
}

// A spot near `u` that rock hides from `from`, optionally `lo`..`hi` from it.
function tacticsCoverSpot(u, from, reach = 200, lo = 0, hi = 1e9) {
  let best = null, top = 1e9;
  for (let r = 48; r <= reach; r += 48) for (let k = 0; k < 12; k++) {
    const p = tacticsAt(u, k * PI / 6, r);
    if (!isWalkableAt(p.x, p.y)) continue;
    const d = distance(p, from);
    if (d < lo || d > hi) continue;
    const score = r - 0.3 * (d - distance(u, from));
    if (score < top && !tacticsLos(p, from)) { top = score; best = p; }
  }
  return best;
}

// Away from `from`, veering if the straight way is shut.
function tacticsAway(u, from, step) {
  const a = tacticsAngle(from, u);
  for (const off of [0, 0.6, -0.6, 1.1, -1.1]) {
    const p = tacticsAt(u, a + off * u.tac.side, step);
    if (isWalkableAt(p.x, p.y) && distance(p, from) > distance(u, from) + step * 0.4 && hasClearPath([u.x, u.y], [p.x, p.y])) return p;
  }
  return tacticsGround(tacticsAt(u, a, step));
}

// ---- Role plans ------------------------------------------------------------------
// c: { u, tac, target, at, d (gap to its edge), reach, clear, bearing (from target to u), slot }
// hold: share of reach it fights from. plan(c) returns [mode, spot|null, commit?].

const tacticsClose = (c, share) => {
  const r = c.reach * share + statsOf(c.target).size;
  return ['close', tacticsFiringSpot(c.u, c.at, c.bearing + c.slot, r) ?? { x: c.at.x, y: c.at.y }];
};
// Keeps between `lo` and `hi` shares of reach.
function tacticsKeep(c, lo, hold, hi) {
  if (c.d < c.reach * lo && c.mayBack) return ['back', tacticsAway(c.u, c.at, Math.max(70, c.reach * hold - c.d))];
  if (c.d <= c.reach * hi && c.clear) {
    if (c.slot && !c.tac.placed) { c.tac.placed = true; const p = tacticsFiringSpot(c.u, c.at, c.axis + c.slot, c.d + statsOf(c.target).size); if (p && distance(p, c.u) > 40) return ['spread', p]; }
    return ['hold', null, 1];
  }
  if (c.d <= c.reach * hi) return ['close', { x: c.at.x, y: c.at.y }, 1];
  return ['close', tacticsFiringSpot(c.u, c.at, c.axis + c.slot, c.reach * hold + statsOf(c.target).size) ?? { x: c.at.x, y: c.at.y }];
}

const TACTICS_ROLES = {
  skirmisher: {
    hold: 0.75, circle: 7, strike: 3, pull: 2.5, pullBy: 120,
    plan(c) {
      const { u, tac, at, target } = c, R = TACTICS_ROLES.skirmisher, r = c.reach * R.hold + statsOf(target).size;
      const off = Math.abs(tacticsTurn(c.bearing - target.torso));
      const enter = phase => { tac.phase = phase; tac.phaseAt = missionTime; };
      if (tac.phase === 'close') {
        if (c.d > c.reach * 1.7) return tacticsClose(c, 1.2);
        enter('circle');
        const rel = tacticsTurn(c.bearing - target.torso);
        if (Math.abs(rel) > 0.25 && !c.flanking) tac.side = Math.sign(rel);
      }
      if (tac.phase === 'circle') {
        if ((off > 1.5 && c.d <= c.reach && c.clear) || missionTime - tac.phaseAt > R.circle) enter('strike');
        else {
          const p = tacticsFiringSpot(u, at, c.bearing + tac.side * 1.1, r) ?? tacticsFiringSpot(u, at, c.bearing - tac.side * 1.1, r);
          return p ? ['circle', p, 1] : tacticsKeep(c, 0, R.hold, 0.9);
        }
      }
      if (tac.phase === 'strike') {
        if (missionTime - tac.phaseAt < R.strike) return c.d <= c.reach * 0.95 && c.clear ? ['strike', null, 1] : tacticsClose(c, R.hold);
        if (!c.mayBack) { enter('circle'); return tacticsClose(c, R.hold); }
        enter('pull');
        return ['pull', tacticsAway(u, at, R.pullBy), R.pull];
      }
      enter('close');
      return tacticsClose(c, R.hold);
    },
  },

  brawler: {
    hold: 0.7, smoke: 170, screen: 260,
    plan(c) {
      const { u, tac, at } = c, R = TACTICS_ROLES.brawler;
      // Smoke once a battle, to cross open ground under fire.
      if (!tac.smoked && u.body && c.d > c.reach && c.d < c.reach + R.smoke && terrain[tileIndexOf(u)] !== TERRAIN.SCRUB
          && chargesLeft(u).some(k => k.kind === 'smoke' && k.ammo > 0)) {
        tac.smoked = true;
        deploy(u, 'smoke', at);
      }
      let axis = c.axis;
      if (!c.flanking && !c.slot) { // stand between the threat and a fragile friend, a little off its line of fire
        const ward = units.find(o => o !== u && tacticsMover(o) && tacticsFragile(o) && distance(o, u) < R.screen && distance(o, at) > c.reach);
        if (ward) axis = tacticsAngle(at, ward) + tac.side * 0.25;
      }
      return tacticsKeep({ ...c, axis }, 0, R.hold * c.range, 0.88);
    },
  },

  sniper: {
    hold: 0.85, lo: 0.55, shots: 3,
    plan(c) {
      const { u, tac } = c, R = TACTICS_ROLES.sniper;
      // No further out than it can keep its own sight of the mark.
      const reach = Math.min(c.reach, (statsOf(u).sight ?? tacticsAggro(u)) * 1.05);
      const k = { ...c, reach };
      if (tac.shots >= R.shots && c.d <= reach) {
        tac.shots = 0;
        tac.side = -tac.side;
        const p = tacticsFiringSpot(u, c.at, c.bearing + tac.side * 0.5, reach * R.hold);
        if (p) return ['shift', p, 2.5];
      }
      return tacticsKeep(k, R.lo, R.hold, 1);
    },
  },

  artillery: {
    hold: 0.75, lo: 0.35, relay: true,
    plan(c) {
      const { u, at, reach } = c, R = TACTICS_ROLES.artillery;
      const hidden = !tacticsLos(u, at);
      if (hidden && c.d >= reach * R.lo && c.d <= reach * 0.95) return ['hold', null];
      if (c.d <= reach * 1.3) {
        const p = tacticsCoverSpot(u, at, 240, reach * 0.45, reach * 0.9);
        if (p) return ['hide', p, 4];
      }
      return tacticsKeep({ ...c, clear: true }, R.lo, R.hold, 0.92);
    },
  },

  missile: {
    hold: 0.7, lo: 0.45,
    plan(c) {
      const R = TACTICS_ROLES.missile, pod = kit(c.u, 'launcher')[0];
      if (!pod?.state.ammo) return tacticsKeep(c, 0, 0.8, 0.9);
      const def = MUNITIONS[pod.def.munition], reach = Math.min(c.reach, def.range);
      // Seekers need a tracked mark: edge in while the reading is weak.
      const weak = c.track.level < 3 && c.d > reach * 0.6;
      return tacticsKeep({ ...c, reach }, Math.max(R.lo, (def.minRange + 50) / reach), R.hold, weak ? 0.65 : 0.92);
    },
  },

  jammer: {
    hold: 0.8, behind: 90, group: 350,
    plan(c) {
      const { u, at } = c, R = TACTICS_ROLES.jammer;
      const group = units.filter(o => o !== u && tacticsMover(o) && o.tac?.role !== 'jammer' && distance(o, u) < R.group);
      if (!group.length) return tacticsKeep(c, 0.5, R.hold, 0.92);
      const mid = tacticsCentre(group), front = Math.min(...group.map(o => distance(o, at)));
      const p = tacticsGround(tacticsAt(at, tacticsAngle(at, mid), Math.max(distance(at, mid), front + 20) + R.behind));
      if (p && distance(p, u) > 40) return ['screened', p];
      return ['hold', null, 1];
    },
  },
};

// ---- Squads ----------------------------------------------------------------------

function tacticsCentre(list) {
  let x = 0, y = 0;
  for (const o of list) { x += o.x; y += o.y; }
  return { x: x / (list.length || 1), y: y / (list.length || 1) };
}
const tacticsSquad = u => tactics()?.squads[u.tac?.squad] ?? null;
const tacticsMembers = s => s.members.map(liveUnit).filter(Boolean);

// Gives every mover its state and, at tier 2, a squad of neighbours.
function tacticsEnlist() {
  const t = tactics();
  if (!t) return;
  const fresh = [];
  for (const u of units) if (tacticsMover(u)) {
    const tac = tacticsEnlistOne(u);
    if (t.tier >= 2 && tac.squad < 0) fresh.push(u);
  }
  while (fresh.length) {
    const lead = fresh.shift(), group = [lead];
    for (let i = 0; i < fresh.length && group.length < TACTICS.squadMax;) {
      const o = fresh[i];
      if (o.tac.wave === lead.tac.wave && !!o.route === !!lead.route && distance(o, lead) < TACTICS.squadGap) group.push(...fresh.splice(i, 1));
      else i++;
    }
    const post = tacticsCentre(group);
    const s = { id: t.squads.length, members: group.map(u => u.id), size: group.length, post, home: post,
      task: 'guard', base: 'guard', goal: null, since: missionTime, state: 'idle', target: -1, flanker: -1,
      axis: 0, engagedAt: 0, until: 0, rally: null, falls: 0, beat: 0, wave: lead.tac.wave, routed: !!lead.route };
    for (const u of group) u.tac.squad = s.id;
    t.squads.push(s);
    s.base = tacticsBaseTask(s, group);
    if (s.wave) { s.goal = { x: lead.homeX, y: lead.homeY }; tacticsAssign(s, 'assault', s.goal); }
    else {
      if (s.base === 'ambush') s.lair = tacticsLair(s);
      const kept = group.map(u => u.path);
      tacticsAssign(s, s.base);
      group.forEach((u, i) => { u.path = kept[i]; });
    }
  }
}

// Something worth standing by: a tagged building or a primary objective's spot.
function tacticsPosts() {
  const out = [];
  for (const o of objectives) {
    if (!o.primary || o.status !== 'open') continue;
    if (o.at) out.push(tileSpot(o.at));
    if (o.tag) for (const u of units) if (u.hp > 0 && u.tag === o.tag && statsOf(u).kind === 'structure') out.push({ x: u.x, y: u.y });
  }
  return out;
}

function tacticsScrub(at, reach = 8) {
  const cx = Math.floor(at.x / TILE), cy = Math.floor(at.y / TILE), out = [];
  for (let y = cy - reach; y <= cy + reach; y++) for (let x = cx - reach; x <= cx + reach; x++)
    if (inBounds(x, y) && terrain[tileIndex(x, y)] === TERRAIN.SCRUB) out.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
  return out.sort((a, b) => distance(a, at) - distance(b, at));
}

// Where a squad would lie in wait: a little way out toward the landing ground.
const tacticsLair = s => tacticsAt(s.post, tacticsAngle(s.post, tactics().drop), Math.min(160, distance(s.post, tactics().drop) / 3));

function tacticsBaseTask(s, group) {
  if (s.wave) return 'assault';
  if (s.routed) return 'patrol';
  const w = tactics().temper;
  const anchored = tacticsPosts().some(p => distance(p, s.post) < 260);
  if (group.some(u => u.tac.key) || (anchored && w.ambush < 2)) return 'guard';
  const light = group.filter(u => u.tac.role === 'skirmisher').length / group.length;
  const lurk = group.length >= 2 && group.some(u => !tacticsFragile(u)) && tacticsScrub(tacticsLair(s), 12).length >= 4;
  const odds = {
    guard: w.guard * (anchored ? 4 : 1.2 - light * 0.6),
    patrol: anchored ? 0 : w.patrol * (0.6 + light),
    ambush: lurk ? w.ambush * (0.6 + light) : 0,
  };
  let roll = random() * (odds.guard + odds.patrol + odds.ambush);
  for (const k in odds) if ((roll -= odds[k]) < 0) return k;
  return 'guard';
}

// ---- Commander -------------------------------------------------------------------
// leash(u, s, t): may this member fight track `t`. idle(u, s): where to go with no fight on.

const tacticsNear = (u, t, k = LEASH) => distance(u, t) <= tacticsAggro(u) * k;
const tacticsSlot = (u, s, p, gap = 44) => {
  const i = s.members.indexOf(u.id);
  return i <= 0 ? p : tacticsAt(p, i * 2.4, gap);
};

const TACTICS_TASKS = {
  guard: {
    leash: (u, s, t) => distance(s.post, t) <= tacticsAggro(u) * TACTICS.guardLeash + 60 || distance(u, t) < 200,
    idle: (u, s) => { const p = tacticsSlot(u, s, s.post); return distance(u, p) > 70 ? p : null; },
  },
  patrol: {
    leash: (u, s, t) => tacticsNear(u, t),
    idle: (u, s) => {
      if (u.route) { if (!u.path.length && (u.wanderTimer -= TACTICS.think) <= 0) { u.wanderTimer = 3 + random() * 4; patrolStep(u); } return undefined; }
      const lead = tacticsMembers(s)[0];
      if (u !== lead) { const p = tacticsSlot(u, s, lead.tac.goal ?? lead); return distance(u, p) > 60 ? p : null; }
      if (u.path.length) return undefined;
      s.beat++;
      const across = tacticsAngle(s.post, tactics().drop) + PI / 2;
      const p = s.beat % 2 ? tacticsAt(s.post, across + (s.beat % 4 === 1 ? 0 : PI) + (random() - 0.5), 220) : s.post;
      return tacticsGround(p);
    },
  },
  investigate: {
    leash: (u, s, t) => tacticsNear(u, t),
    idle: (u, s) => { const p = tacticsSlot(u, s, s.goal ?? s.post, 60); return distance(u, p) > 60 ? p : null; },
  },
  ambush: {
    leash: (u, s, t) => distance(u, t) <= TACTICS.spring || missionTime - u.tac.hitAt < 3,
    idle: (u, s) => {
      const i = s.members.indexOf(u.id), p = s.spots?.[i] ?? s.post;
      if (distance(u, p) > 24 && !u.tac.settled) return p;
      u.tac.settled = true;
      return null;
    },
  },
  reinforce: {
    leash: (u, s, t) => tacticsNear(u, t, TACTICS.assaultLeash),
    idle: (u, s) => { const p = tacticsSlot(u, s, s.goal ?? s.post); return distance(u, p) > 80 ? p : null; },
  },
  assault: {
    leash: (u, s, t) => tacticsNear(u, t, TACTICS.assaultLeash),
    idle: (u, s) => {
      const t = tactics();
      const goal = s.wave && !t.lastStand ? { x: u.homeX, y: u.homeY } : tacticsSlot(u, s, s.goal ?? t.last ?? t.drop);
      return distance(u, goal) > 70 ? goal : null;
    },
  },
};

function tacticsAssign(s, task, goal = null) {
  const members = tacticsMembers(s);
  s.task = task; s.goal = goal ? { x: goal.x, y: goal.y } : null; s.since = missionTime;
  if (task === 'ambush') {
    const spots = [];
    for (const p of tacticsScrub(s.lair ?? tacticsCentre(members.length ? members : [s.post]), 12)) {
      if (spots.every(q => distance(p, q) >= 40)) spots.push(p);
      if (spots.length >= s.members.length) break;
    }
    s.spots = s.members.map((_, i) => spots[i] ?? spots[0] ?? s.post);
  }
  for (const u of members) {
    u.silent = task === 'ambush';
    u.tac.settled = false; u.tac.goal = null;
    u.tac.next = Math.min(u.tac.next, missionTime + 0.3);
    if (u.targetId < 0 && !s.wave) u.path = [];
  }
}

// Tracks the side holds, as [unit, track].
function tacticsTracks() {
  const out = [];
  for (const [id, t] of tracks[ENEMY]) { const u = liveUnit(id); if (u && u.team === PLAYER && t.level >= 1) out.push([u, t]); }
  return out;
}
const tacticsNearest = (at, list) => list.reduce((best, t) => !best || distance(at, t) < distance(at, best) ? t : best, null);

function tacticsCommand() {
  const t = tactics(), w = t.temper;
  const known = tacticsTracks().map(([, k]) => k);
  const seen = known.filter(tacticsFresh), faint = known.filter(k => !tacticsFresh(k));
  const live = t.squads.filter(s => tacticsMembers(s).length);
  const fighting = live.filter(s => s.state === 'fight');
  let helping = live.filter(s => s.task === 'reinforce' && s.state !== 'fight').length;
  let searching = live.filter(s => s.task === 'investigate').length;
  const centre = s => tacticsCentre(tacticsMembers(s));
  for (const s of live) {
    if (t.lastStand) {
      const goal = t.last ?? t.drop;
      // Nobody at the last known place: sweep on through fixed ground.
      if (s.task !== 'assault') tacticsAssign(s, 'assault', goal);
      else if (s.state !== 'fight' && distance(centre(s), s.goal ?? goal) < 120) {
        s.beat++;
        s.goal = tacticsGround(s.beat % 3 === 0 ? t.drop : tacticsAt({ x: WORLD_W / 2, y: WORLD_H / 2 }, s.beat * 2.4 + s.id, 450)) ?? t.drop;
      } else if (t.last && seen.length) s.goal = { x: t.last.x, y: t.last.y };
      continue;
    }
    if (s.wave || s.state !== 'idle') continue;
    const here = centre(s), age = missionTime - s.since;
    if (s.task === 'investigate' || s.task === 'reinforce' || (s.task === 'assault' && s.base !== 'assault')) {
      if (age > 25 || (s.goal && distance(here, s.goal) < 110 && age > 6)) tacticsAssign(s, s.base);
      continue;
    }
    if (s.routed || s.task === 'ambush') continue;
    const anchored = s.base === 'guard' && tacticsPosts().some(p => distance(p, s.post) < 260);
    const fight = tacticsNearest(here, fighting.map(f => ({ ...(tracks[ENEMY].get(f.target) ?? f.post), f })));
    if (fight && helping < Math.round(TACTICS.reinforcers * w.reinforce) && distance(here, fight) < TACTICS.reinforce * w.reinforce * (anchored ? 0.6 : 1)) {
      helping++;
      tacticsAssign(s, 'reinforce', fight);
      tacticsCall(tacticsMembers(s)[0], 'tacReinforce');
      continue;
    }
    const blip = tacticsNearest(here, faint.length ? faint : seen);
    if (blip && !searching && distance(here, blip) < TACTICS.investigate * w.investigate * (anchored ? 0.6 : 1)) {
      searching++;
      tacticsAssign(s, 'investigate', blip);
      tacticsCall(tacticsMembers(s)[0], 'tacSearch');
      continue;
    }
    if (!anchored && t.last && age > 20 && random() < 0.08 * w.assault) {
      tacticsAssign(s, 'assault', t.last);
      tacticsCall(tacticsMembers(s)[0], 'tacAssault');
    }
  }
}

// ---- Squad decisions ---------------------------------------------------------------

// May this unit give ground now?
function tacticsMayRetreat(u) {
  const t = tactics();
  if (t.lastStand) return false;
  return !(u.tac.key && u.tac.falls >= 1);
}

function tacticsScore(from, o, k, current) {
  let score = distance(from, k);
  if (tacticsFresh(k)) score -= TARGET_BIAS.wounded * (1 - tacticsShare(o));
  else score += 150;
  if (o.id === current) score -= TARGET_BIAS.current;
  return score;
}

function tacticsSquadStep(s) {
  const t = tactics(), w = t.temper, members = tacticsMembers(s);
  if (!members.length) return;
  const here = tacticsCentre(members);

  if (s.state === 'regroup') {
    if (missionTime < s.until && !t.lastStand) return;
    s.state = 'idle'; s.size = members.length; s.target = -1;
    tacticsCall(members[0], 'tacRegroup');
    for (const u of members) { u.tac.until = 0; u.tac.next = 0; }
  }

  // Shared target: the best track any member is fighting or can see.
  const options = [];
  for (const [o, k] of tacticsTracks())
    if (members.some(u => u.targetId === o.id || (TACTICS_TASKS[s.task].leash(u, s, k) && tacticsSees(u, o)))) options.push([o, k]);
  if (!options.length) {
    if (s.state === 'fight') { s.state = 'idle'; s.target = -1; s.flanker = -1; s.calmAt = missionTime; }
    return;
  }
  options.sort((a, b) => tacticsScore(here, a[0], a[1], s.target) - tacticsScore(here, b[0], b[1], s.target));
  const [mark, k] = options[0];

  if (s.task === 'ambush') {
    tacticsAssign(s, 'assault', k);
    s.base = 'guard';
    tacticsCall(members[0], 'tacAmbush', true);
  }
  if (s.state !== 'fight') {
    const again = missionTime - (s.calmAt ?? -99) < 10; // the same fight, picked up again
    s.state = 'fight'; s.engagedAt = again ? missionTime - TACTICS.flankTime : missionTime; s.axis = tacticsAngle(k, here);
    const line = members.filter(u => !tacticsFragile(u));
    s.flanker = -1;
    if (!again && members.length >= 3 && line.length >= 2 && w.flank >= 0.5) {
      const f = line.reduce((a, b) => statsOf(b).speed > statsOf(a).speed ? b : a);
      s.flanker = f.id;
      const rel = tacticsTurn(tacticsAngle(k, f) - s.axis);
      f.tac.side = Math.abs(rel) > 0.05 ? Math.sign(rel) : f.tac.side;
      tacticsCall(f, 'tacFlank');
    }
    const rest = members.filter(u => u.id !== s.flanker)
      .sort((a, b) => tacticsTurn(tacticsAngle(k, a) - s.axis) - tacticsTurn(tacticsAngle(k, b) - s.axis));
    rest.forEach((u, i) => { u.tac.slot = (i - (rest.length - 1) / 2) * TACTICS.spread; u.tac.placed = false; });
    if (s.flanker > 0) liveUnit(s.flanker).tac.slot = 0;
  }
  s.target = mark.id;
  for (const u of members) if (u.targetId < 0 && TACTICS_TASKS[s.task].leash(u, s, k)) { u.targetId = mark.id; u.tac.next = 0; }

  // Half gone: fall back together.
  const lost = 1 - members.length / s.size, limit = clamp(TACTICS.broken / Math.max(0.1, w.retreat), 0.3, 1.01);
  if (s.size >= 3 && !s.falls && lost >= limit - 1e-9 && !s.wave && members.every(tacticsMayRetreat)) {
    s.state = 'regroup'; s.until = missionTime + TACTICS.regroup; s.falls++; s.flanker = -1;
    const back = tacticsAt(here, tacticsAngle(k, here), TACTICS.regroupBack);
    s.rally = tacticsGround(back) ?? s.home;
    for (const u of members) { u.tac.falls++; u.tac.until = 0; u.tac.next = 0; u.tac.coverAt = missionTime + TACTICS.coverRest; }
    tacticsCall(members[0], 'tacFallBack', true);
  }
}

// The last few of a cull or destroyAll stop hiding.
function tacticsLastStand() {
  for (const o of objectives) {
    if (!o.primary || !objectiveLive(o) || (o.type !== 'cull' && o.type !== 'destroyAll')) continue;
    const left = units.filter(u => tacticsMover(u) && (o.type === 'cull' || u.type === o.unitType)).length;
    if (left && (left <= TACTICS.lastFew || (o.type === 'cull' && countLeft(o) <= TACTICS.lastFew))) return true;
  }
  return false;
}

function tacticsStep() {
  const t = tactics();
  if (missionTime < t.squadAt) return;
  t.squadAt = missionTime + TACTICS.squadTick;
  tacticsEnlist();
  for (const [, k] of tacticsTracks()) { t.last = { x: k.x, y: k.y }; break; }
  t.lastStand = tacticsLastStand();
  if (t.tier < 2) return;
  for (const s of t.squads) tacticsSquadStep(s);
  if (missionTime >= t.next || (t.lastStand && !t.stood)) {
    t.stood = t.lastStand;
    t.next = missionTime + TACTICS.command;
    tacticsCommand();
  }
}

// ---- One unit ----------------------------------------------------------------------

// Artillery takes any fresh identified track its side holds.
const tacticsSees = (u, o) => TACTICS_ROLES[u.tac.role].relay ? tacticsFresh(trackOf(ENEMY, o)) : canSee(ENEMY, o, u);

function tacticsLeashed(u, k) {
  if (tactics().lastStand) return true;
  const s = tacticsSquad(u);
  return s ? TACTICS_TASKS[s.task].leash(u, s, k) : tacticsNear(u, k);
}

function tacticsPick(u) {
  const s = tacticsSquad(u);
  let best = null, top = Infinity;
  for (const [o, k] of tacticsTracks()) {
    if (!tacticsSees(u, o) || !tacticsLeashed(u, k)) continue;
    let score = tacticsScore(u, o, k, u.targetId);
    if (o.id === u.lastHitBy) score -= TARGET_BIAS.attacker;
    if (s && o.id === s.target) score -= TACTICS.shared;
    if (score < top) { top = score; best = o; }
  }
  return best;
}

const tacticsHot = u => !!u.body && (Object.values(u.body.modules).some(m => m.hot)
  || (!u.heatOverride && modulesWith(u, 'weapon').some(id => isWorking(u, id)) && !readyWeapons(u).length));

// Seconds until `u` is in range of `k`.
const tacticsEta = (u, k) => Math.max(0, distance(u, k) - statsOf(u).range * 0.85) / Math.max(10, statsOf(u).speed);

// Chooses this unit's next move in a fight.
function tacticsDecide(u, target, k, seen, reach, clear) {
  const t = tactics(), w = t.temper, tac = u.tac, s = tacticsSquad(u), at = { x: k.x, y: k.y };
  const d = distance(u, at) - statsOf(target).size;

  if (s?.state === 'regroup') return tacticsDo(u, 'fallback', tacticsSlot(u, s, s.rally), 3);

  if (t.tier >= 2 && u.body) {
    if (TACTICS.aces.includes(u.mark)) {
      const push = seen && tacticsShare(target) < TACTICS.finish && !Object.values(u.body.modules).some(m => m.hot);
      if (push && !u.heatOverride) tacticsCall(u, 'tacOverride');
      u.heatOverride = push;
    }
    if (tac.mode === 'cover' && missionTime < tac.coverEnd && !t.lastStand) return;
    const hurt = !tac.falls && tacticsShare(u) < TACTICS.hurt * Math.min(1.3, w.retreat);
    if ((hurt || tacticsHot(u)) && !u.heatOverride && missionTime >= tac.coverAt && w.retreat >= 0.5 && tacticsMayRetreat(u)) {
      const p = tacticsCoverSpot(u, at, 160) ?? (hurt ? tacticsAway(u, at, 110) : null);
      tac.coverAt = missionTime + 3;
      if (p && tacticsDo(u, 'cover', p, TACTICS.cover)) {
        tac.falls++; tac.coverEnd = missionTime + TACTICS.cover + 1; tac.coverAt = missionTime + TACTICS.coverRest;
        tacticsCall(u, hurt ? 'tacFallBack' : 'tacCover');
        return;
      }
    }
  }

  if (!seen) { // head for where it was last known
    if (distance(u, at) < 50) return tacticsDo(u, 'search', null, 1);
    return tacticsDo(u, 'chase', at, 1);
  }

  let flanking = false, axis = tacticsAngle(at, u);
  if (s && s.state === 'fight' && s.target === target.id) {
    axis = s.axis;
    const since = missionTime - s.engagedAt;
    flanking = s.flanker === u.id && since < TACTICS.flankTime;
    if (!flanking && since < TACTICS.wait * w.wait && d > reach && missionTime - tac.hitAt > 3) {
      const mine = tacticsEta(u, k);
      const late = Math.max(...tacticsMembers(s).filter(o => !tacticsFragile(o)).map(o => tacticsEta(o, k)), 0);
      if (late - mine > TACTICS.waitGap) return tacticsDo(u, 'wait', null, 0.5);
    }
    if (flanking && tac.role !== 'skirmisher') {
      const want = s.axis + tac.side * TACTICS.flank, gap = tacticsTurn(want - axis);
      if (Math.abs(gap) > 0.35) {
        const p = tacticsFiringSpot(u, at, axis + clamp(gap, -0.9, 0.9), Math.max(reach * 0.9, Math.min(d, reach * 1.5)) + statsOf(target).size);
        if (p) return tacticsDo(u, 'flank', p, 1.5);
      }
    }
  }
  if (missionTime < tac.until && tac.mode !== 'chase' && tac.mode !== 'idle' && !(tac.mode === 'close' && d <= reach * 0.8 && clear && !tac.slot)) return;
  if (tac.mode === 'close' && d <= reach * 0.75 && clear && tac.role !== 'skirmisher' && tac.role !== 'artillery' && tac.role !== 'jammer' && d > reach * 0.55) {
    tac.placed = true;
    return tacticsDo(u, 'hold', null, 1);
  }

  const c = { u, tac, target, track: k, at, d, reach, clear, bearing: tacticsAngle(at, u), axis, slot: s && s.target === target.id ? tac.slot : 0,
    flanking, range: w.range, mayBack: !t.lastStand && !(tac.key && (tac.falls || tac.kites >= TACTICS.keyKites)) };
  let [mode, p, commit] = TACTICS_ROLES[tac.role].plan(c);
  if (tac.key && (mode === 'back' || mode === 'pull')) tac.kites++;
  // A slow line moves up in bounds and halts between them.
  if (mode === 'close' && p && w.pace < 1 && distance(u, p) > 60) {
    if (tac.mode === 'bound') return tacticsDo(u, 'halt', null, (1 - w.pace) * 3);
    p = tacticsAt(u, tacticsAngle(u, p), Math.min(distance(u, p), 70));
    mode = 'bound'; commit = 1;
  }
  if (mode === 'close' && p && !clear && d <= reach) { p = at; commit = 1; }
  // Guards fight from their ground.
  if (p && s?.task === 'guard' && distance(p, s.post) > tacticsAggro(u) * TACTICS.guardLeash) p = tacticsAt(s.post, tacticsAngle(s.post, p), tacticsAggro(u) * TACTICS.guardLeash);
  return tacticsDo(u, mode, p, commit);
}

function tacticsIdle(u, stats, dt) {
  const t = tactics(), tac = u.tac, s = tacticsSquad(u);
  if (u.heatOverride) u.heatOverride = false;
  if (!s && !t.lastStand) { tac.mode = 'idle'; tac.goal = null; return false; } // tier 1 wanders as before
  u.torso = turnToward(u.torso, u.heading, dt * 4);
  if (missionTime < tac.next) return true;
  tac.next = missionTime + TACTICS.think;
  if (s?.state === 'regroup') { tacticsDo(u, 'fallback', tacticsSlot(u, s, s.rally), 2); return true; }
  if (!s) {
    if (u.path.length) return true;
    tac.beat = (tac.beat ?? 0) + 1;
    let p = t.last ?? t.drop;
    if (distance(u, p) < 120 || tac.beat > 1) p = tac.beat % 3 === 0 ? t.drop : tacticsGround(tacticsAt({ x: WORLD_W / 2, y: WORLD_H / 2 }, tac.beat * 2.4 + u.id, 450));
    if (!tacticsDo(u, 'hunt', p)) tac.beat--;
    return true;
  }
  // A route someone else gave (a call for help) is walked first.
  if (u.path.length && !tac.goal && tac.mode === 'idle') { tac.errand = true; return true; }
  if (tac.errand) { tac.errand = false; tac.next = missionTime + 5; return true; }
  const p = TACTICS_TASKS[s.task].idle(u, s);
  if (p === undefined) return true;
  // The same walk ended short (crowded or blocked): rest before trying again.
  if (p && !u.path.length && tac.goal && tac.mode === s.task && distance(tac.goal, p) < 30) {
    tac.goal = null; tac.mode = 'idle'; tac.next = missionTime + 4;
    if (s.task === 'ambush') tac.settled = true;
    return true;
  }
  if (p) tacticsDo(u, s.task, p, 1);
  else if (s.task === 'ambush' || tac.mode !== 'idle') { tacticsHalt(u); tac.mode = 'idle'; }
  return true;
}

// Runs one tick for a mobile enemy. False hands the tick to the legacy code.
function tacticsThink(u, stats, dt) {
  const tier = tacticsTier();
  if (!tier) {
    if (u.tac) { u.silent = false; u.heatOverride = false; delete u.tac; } // switched to easy mid-battle
    return false;
  }
  if (!u.tac || (tier >= 2 && u.tac.squad < 0)) {
    tacticsEnlist();
    u.tac.next = missionTime + (u.id % 10) / 10 * TACTICS.think;
  }
  tacticsStep();
  const tac = u.tac, s = tacticsSquad(u);

  let target = liveUnit(u.targetId), k = target && trackOf(ENEMY, target);
  if (target && (!k || (s?.state !== 'regroup' && tac.mode !== 'cover' && !tacticsLeashed(u, k)))) {
    target = null; u.targetId = -1; tac.target = -1; tac.until = 0;
    if (!s && !tactics().lastStand) { u.path = findPath(u.x, u.y, u.homeX, u.homeY); tac.mode = 'idle'; tac.goal = null; }
    else { tac.next = 0; tac.mode = 'return'; u.path = []; }
  }
  if (!target) {
    target = tracks[ENEMY].size ? tacticsPick(u) : null;
    if (!target) return tacticsIdle(u, stats, dt);
    if (s?.task === 'ambush') {
      tacticsAssign(s, 'assault', trackOf(ENEMY, target)); s.base = 'guard';
      tacticsCall(u, 'tacAmbush', true);
    }
    if (s) { u.targetId = target.id; if (s.state === 'idle') tacticsSquadStep(s); }
    else alertSquad(u, target);
  }

  u.retargetTimer = (u.retargetTimer ?? 1) - dt;
  if (u.retargetTimer <= 0) {
    u.retargetTimer = 1 + random();
    const better = tacticsPick(u);
    u.lastHitBy = -1;
    if (better && better !== target) { target = better; u.targetId = better.id; }
  }
  k = trackOf(ENEMY, target);

  const seen = tacticsSees(u, target), mixed = mixedGuns(u);
  const reach = mixed ? engageRange(u) : stats.range, far = mixed ? maxGunRange(u) : stats.range;
  const d = distance(u, k) - statsOf(target).size;
  const clear = seen && (d > far + 60 || hasShot(u, target));

  if (tac.target !== target.id) {
    tac.target = target.id; tac.next = 0; tac.until = 0; tac.phase = 'close'; tac.phaseAt = missionTime; tac.placed = false;
  } else if (tac.seen && !seen && tac.mode !== 'cover' && tac.mode !== 'fallback' && tac.mode !== 'hide') { tac.next = 0; tac.until = 0; }
  else if (!tac.seen && seen && (tac.mode === 'chase' || tac.mode === 'search')) tac.next = 0;
  tac.seen = seen;

  if (missionTime >= tac.next) {
    tac.next = missionTime + TACTICS.think * (0.9 + (u.id % 5) * 0.05);
    tacticsDecide(u, target, k, seen, reach, clear);
  }
  // Stop walking into the mark once close enough.
  if (tac.mode === 'close' && clear && d <= reach * 0.7 && u.path.length && tac.role !== 'jammer') { tacticsHalt(u); tac.until = 0; tac.next = Math.min(tac.next, missionTime + 0.2); }

  let mark = seen && d <= far && clear ? target : null;
  if (!mark && s && tracks[ENEMY].size > 1) // the shared mark is out of reach: shoot what is in it
    for (const [o, o2] of tacticsTracks())
      if (o !== target && distance(u, o2) - statsOf(o).size <= far && tacticsSees(u, o) && hasShot(u, o)) { mark = o; break; }
  if (mark) aimAndFire(u, mark, stats, dt);
  else u.torso = turnToward(u.torso, u.heading, dt * 4);
  return true;
}
