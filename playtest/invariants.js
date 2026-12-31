// Bug oracles. Unlike bots, these may read hidden state.
// Each finding: { kind, detail, t }. Add a check: push [kind, detail] in SNAPSHOT, or
// track it over time in Watcher; then add a mutant in mutants.js that it must catch.

const STUCK_SECONDS = 8;        // a unit with a route that hasn't moved 12 px in this long
const ENEMY_STUCK_SECONDS = 15;
const SOFTLOCK_SECONDS = 6;     // primaries done but no win screen
const ORDER_SLACK = 3 * 32;     // a finished move order ends this close to its destination

const SNAPSHOT = `JSON.stringify((() => {
  const bad = [], finite = Number.isFinite, PHASES = ['brief', 'lab', 'play', 'paused', 'over'];
  const name = u => u.type + '#' + u.id;
  if (!PHASES.includes(phase)) bad.push(['phase', 'unknown phase ' + phase]);
  if ((phase === 'play') !== !!overlay.hidden) bad.push(['overlay', 'dialog ' + (overlay.hidden ? 'hidden' : 'shown') + ' during ' + phase]);
  for (const u of units) {
    const s = statsOf(u);
    for (const k of ['x', 'y', 'hp', 'heading', 'torso', 'gaitPhase', 'cooldown', 'moveBlend'])
      if (!finite(u[k])) bad.push(['nan', name(u) + '.' + k + ' = ' + u[k]]);
    if (u.hp > s.maxHp + 1e-6) bad.push(['hp-overflow', name(u) + ' hp ' + u.hp.toFixed(1) + ' > max ' + s.maxHp]);
    for (const [id, a] of [['', u.armor], ...Object.entries(u.body?.parts ?? {}).map(([id, p]) => [' ' + id, p.armor])])
      if (a && Object.values(a).some(v => !(v >= 0))) bad.push(['armor', name(u) + id + ' armor ' + Object.values(a).map(v => v.toFixed(1))]);
    if (u.body && u.team === 0) {
      const fit = Object.fromEntries(Object.entries(u.body.defs || {}).map(([id, d]) => [id, d.item]));
      if (!legalFit(u.type, fit)) bad.push(['illegal-fit', name(u) + ' ' + JSON.stringify(fit)]);
    }
    if (u.body) {
      for (const [kind, nodes] of [['part', u.body.parts], ['module', u.body.modules]])
        for (const [id, n] of Object.entries(nodes)) {
          const where = name(u) + ' ' + kind + ' ' + id;
          if (![n.hp, n.max, n.heat].every(finite)) { bad.push(['nan', where + ' hp ' + n.hp + ' heat ' + n.heat]); continue; }
          if (n.hp < 0 || n.hp > n.max + 1e-6) bad.push(['body', where + ' hp ' + n.hp.toFixed(1) + ' outside 0..' + n.max.toFixed(1)]);
          if (kind === 'part' && (n.state === 'ok') !== (n.hp > 0)) bad.push(['body', where + ' is ' + n.state + ' at hp ' + n.hp.toFixed(1)]);
        }
      const alive = u.body.parts.torso.state === 'ok' && u.body.modules.reactor.hp > 0;
      if (alive !== (u.hp > 0)) bad.push(['body', name(u) + ' hp ' + u.hp.toFixed(1) + ' but torso ' + u.body.parts.torso.state + ', reactor ' + u.body.modules.reactor.hp.toFixed(1)]);
    }
    if (u.x < 0 || u.y < 0 || u.x > WORLD_W || u.y > WORLD_H) bad.push(['bounds', name(u) + ' at ' + u.x.toFixed(0) + ',' + u.y.toFixed(0)]);
    else if (s.speed > 0 && !u.jump && !isWalkableAt(u.x, u.y)) bad.push(['unwalkable', name(u) + ' on blocked tile ' + Math.floor(u.x / TILE) + ',' + Math.floor(u.y / TILE)]);
  }
  for (const s of shots) if (![s.x, s.y, s.targetX, s.targetY, s.damage].every(finite)) bad.push(['nan', 'shot from ' + s.sourceId]);
  // Every round fired ends exactly once (hit or miss), within its flight time.
  const ledger = globalThis.__shotLedger;
  if (ledger && ledger.fired !== ledger.resolved + shots.length)
    bad.push(['shot-accounting', 'fired ' + ledger.fired + ' but resolved ' + ledger.resolved + ' with ' + shots.length + ' in flight']);
  for (const s of shots) if (missionTime - s.born > s.length / s.speed + 0.5)
    bad.push(['shot-accounting', s.weapon + ' round from ' + s.sourceId + ' still flying after ' + (missionTime - s.born).toFixed(1) + 's']);
  for (const d of debris) {
    const what = 'debris ' + d.type + '.' + d.part;
    if (![d.x, d.y, d.z, d.vx, d.vy, d.vz, d.yaw, d.age].every(finite)) { bad.push(['nan', what]); continue; }
    if (!d.settled && d.age > DEBRIS.grace + 0.1) bad.push(['debris', what + ' still flying after ' + d.age.toFixed(2) + 's']);
    if (d.settled && (d.vx || d.vy || d.vz || d.z)) bad.push(['debris', what + ' settled but moving']);
    if (solidAt(d.x, d.y)) bad.push(['debris', what + ' inside rock or off the map at ' + d.x.toFixed(0) + ',' + d.y.toFixed(0)]);
  }
  if (debris.length > DEBRIS.max) bad.push(['leak', 'debris ' + debris.length + ' > ' + DEBRIS.max]);
  // Sensing never reaches through rock, and only an identified, freshly held enemy is shown.
  // Checked by sampling the line, not with the game's own line-of-sight code.
  for (const u of units) {
    const t = tracks[PLAYER].get(u.id);
    if (u.team === ENEMY && statsOf(u).kind !== 'structure' && canSee(PLAYER, u) && !(t && t.level >= 2 && t.age === 0))
      bad.push(['perception', name(u) + ' shown without an identified track']);
    if (!t || t.age !== 0) continue;
    // A drone looks down over rock, so the reading must come from where one the lance flew really is.
    if (t.aerial) {
      const d = drones.find(d => d.id === t.aerial); // gone if shot down since the sweep
      if (!globalThis.__flown?.has(t.aerial) || d && Math.hypot(d.x - t.by[0], d.y - t.by[1]) > 60) bad.push(['perception', name(u) + ' seen from the air with no drone there']);
      continue;
    }
    const [ax, ay] = t.by, [bx, by] = t.at, n = Math.ceil(Math.hypot(bx - ax, by - ay) / 2);
    for (let i = 1; i < n; i++) {
      const tx = Math.floor((ax + (bx - ax) * i / n) / TILE), ty = Math.floor((ay + (by - ay) * i / n) / TILE);
      if (terrain[ty * MAP_W + tx] === TERRAIN.ROCK && !(tx === Math.floor(bx / TILE) && ty === Math.floor(by / TILE))) {
        bad.push(['perception', name(u) + ' sensed through rock at tile ' + tx + ',' + ty]); break;
      }
    }
  }
  for (const what of globalThis.__badFire?.splice(0) ?? []) bad.push(['fired-module', what]);
  for (const what of globalThis.__badSalvage?.splice(0) ?? []) bad.push(['salvage', what]);
  for (const s of campaign.stores || []) if (!(s.condition > 0) || !ITEMS[s.item]) bad.push(['salvage', 'store ' + s.item + ' at ' + s.condition]);
  else if (!(ITEMS[s.item].price > 0)) bad.push(['salvage', 'store ' + s.item + ' worth nothing']);
  if (!((campaign.scrap ?? 0) >= 0)) bad.push(['salvage', 'scrap ' + campaign.scrap]);
  for (const what of globalThis.__badArmor?.splice(0) ?? []) bad.push(['armor', what]);
  for (const what of globalThis.__badPower?.splice(0) ?? []) bad.push(['power', what]);
  for (const what of globalThis.__badSteer?.splice(0) ?? []) bad.push(['missile', what]);
  for (const what of globalThis.__badIntercept?.splice(0) ?? []) bad.push(['point-defense', what]);
  for (const d of drones) if (![d.x, d.y, d.z, d.life, d.hp].every(Number.isFinite) || d.life > DRONES[d.kind].life || !inBounds(Math.floor(d.x / TILE), Math.floor(d.y / TILE)))
    bad.push(['drone', d.kind + ' ' + d.id + ' at ' + d.x + ',' + d.y + ' life ' + d.life]);
  for (const what of globalThis.__badDamage?.splice(0) ?? []) bad.push(['damage-conservation', what]);
  for (const id of selected) {
    const u = units.find(u => u.id === id);
    if (!u || u.hp <= 0 || u.team !== PLAYER) bad.push(['selection', 'selected id ' + id + ' is ' + (u ? name(u) + ' hp ' + u.hp : 'gone')]);
  }
  for (const m of missiles) {
    const flown = Math.max(0, missionTime - m.born - m.delay), burnt = m.maxFuel - m.fuel;
    if (![m.x, m.y, m.z, m.vx, m.vy, m.vz, m.fuel].every(finite)) bad.push(['missile', m.weapon + ' from ' + m.sourceId + ' not finite']);
    else if (!(m.fuel >= -1e-9 && m.fuel <= m.maxFuel) || Math.abs(flown - burnt) > 0.2)
      bad.push(['missile', m.weapon + ' from ' + m.sourceId + ' flew ' + flown.toFixed(1) + 's on ' + burnt.toFixed(1) + 's of ' + m.maxFuel + 's fuel']);
  }
  if (missiles.length > 200) bad.push(['leak', 'missiles ' + missiles.length]);
  if (!(campaign.credits >= 0)) bad.push(['economy', 'credits ' + campaign.credits]);
  for (const t of (typeof lanceIds === 'function' ? lanceIds() : ROSTER)) {
    if (powerUsed(t) > powerSupply(t)) bad.push(['economy', t + ' power ' + powerUsed(t) + ' > ' + powerSupply(t)]);
    for (const k in UPGRADES) { const l = levelOf(t, k); if (!(Number.isInteger(l) && l >= 0 && l <= MAX_UPGRADE_LEVEL)) bad.push(['economy', t + ' ' + k + ' level ' + l]); }
  }
  const hullCap = SHIPS[campaign.ship?.hull]?.hangar ?? 4;
  if (mode === 'run' && (campaign.hangar || []).length > hullCap)
    bad.push(['hangar-overflow', 'hangar ' + campaign.hangar.length + ' > cap ' + hullCap]);
  if (mode === 'run' && typeof crewCap === 'function' && (campaign.crew || []).length > crewCap())
    bad.push(['hangar-overflow', 'crew ' + campaign.crew.length + ' > berths ' + crewCap()]);
  const html = overlay.hidden ? '' : (dialog.innerHTML || '');
  if (html.includes('talk-choice') && !html.includes('talk-portrait') && !html.includes('assets/portraits/'))
    bad.push(['portrait', 'talk overlay without a portrait']);
  if (!(soundsPlaying >= 0 && soundsPlaying <= MAX_SOUNDS)) bad.push(['sound', 'soundsPlaying ' + soundsPlaying]);
  if (particles.length > 6000 || shots.length > 600 || beams.length > 300 || pings.length > 200)
    bad.push(['leak', 'particles ' + particles.length + ' shots ' + shots.length + ' beams ' + beams.length + ' pings ' + pings.length]);
  for (const o of objectives) if (!['open', 'done', 'failed'].includes(o.status)) bad.push(['objective', o.text + ' status ' + o.status]);
  return {
    bad, t: missionTime, phase, battle: __battle,
    primariesDone: objectives.length > 0 && objectives.filter(o => o.primary).every(o => o.status === 'done'),
    movers: units.filter(u => statsOf(u).speed > 0).map(u => [u.id, name(u), u.team, u.x, u.y, u.path.length, u.order, u.path.at(-1) ?? null, mobility(u) > 0 && !planted(u)]),
    mode, credits: campaign.credits, wins: campaign.contractsWon || 0,
    marks: typeof heraldry !== 'undefined' ? heraldry.marks : 0,
    crew: (campaign.crew || []).map(c => ({ id: c.id, upkeep: c.upkeep, loyalty: c.loyalty })),
    reward: currentMission()?.reward || 0, bounty,
    sides: objectives.filter(o => !o.primary && o.status === 'done').reduce((n, o) => n + (o.reward || 0), 0),
    html,
  };
})())`;

// Checks one game over time. `check()` after each bot decision; returns new findings.
// `orders: false` for bots that press Stop, which legitimately ends a move early.
class Watcher {
  constructor(game, { orders = true } = {}) {
    this.g = game; this.watchOrders = orders;
    this.seen = new Set(); this.track = new Map(); this.orders = new Map(); this.doneSince = null; this.lastT = 0;
    this.lastPlay = null; this.lastMarks = null; this.lastCredits = null;
    game.run(`globalThis.__battle = 0; on('missionStart', () => __battle++);`); // unit ids restart each battle
    game.run(`globalThis.__shotLedger = { fired: 0, resolved: 0 };
      on('missionStart', () => { __shotLedger.fired = __shotLedger.resolved = 0; });
      on('fire', () => __shotLedger.fired++); on('impact', () => __shotLedger.resolved++);`);
    // A round that bounced off armor, with no EM in it, costs no hp anywhere on the unit.
    game.run(`globalThis.__badArmor = []; { let last = new WeakMap();
      const pool = u => u.body ? [u.body.parts, u.body.modules].flatMap(n => Object.values(n)).reduce((sum, n) => sum + n.hp, 0) : u.hp;
      on('missionStart', () => { last = new WeakMap(units.map(u => [u, pool(u)])); });
      on('damage', ({ target, pen, types }) => {
        const before = last.get(target), now = pool(target);
        if (pen === 'bounce' && !types.em && before !== undefined && now < before - 1e-6)
          __badArmor.push(target.type + '#' + target.id + ' lost ' + (before - now).toFixed(1) + ' hp to a bounce');
        last.set(target, now);
      }); }`);
    // A round that goes through things shares its damage out: all told, never more than it left with.
    game.run(`globalThis.__badDamage = []; { const spent = new WeakMap();
      on('damage', ({ target, amount, round }) => {
        if (!round) return;
        if (!spent.has(round)) spent.set(round, { cap: round.damage, sum: 0 }); // first strike: still whole
        const { playerTakes, enemyTakes } = DIFFICULTY[option('difficulty')], r = spent.get(round);
        r.sum += amount / (target.team === PLAYER ? playerTakes : target.team === ENEMY ? enemyTakes : 1);
        if (r.sum > r.cap + 1e-6) __badDamage.push(round.weapon + ' round of ' + r.cap + ' dealt ' + r.sum.toFixed(1));
      }); }`);
    game.run(`globalThis.__flown = new Set(); on('droneLaunch', ({ drone }) => { if (drone.team === PLAYER) __flown.add(drone.id); });`);
    // Point defense only ever shoots at the other side, within its range.
    game.run(`globalThis.__badIntercept = []; on('intercept', ({ unit, target }) => {
      const d = Math.hypot(unit.x - target.x, unit.y - target.y);
      if (target.team === unit.team) __badIntercept.push(unit.type + ' shot its own side');
      if (d > MODULE_ROLES.pd.range + 5) __badIntercept.push(unit.type + ' shot at ' + Math.round(d) + 'px, range ' + MODULE_ROLES.pd.range);
    });`);
    // A missile turns only while something holds its target for it: a working designator with a
    // line to it (laser), its own shooter seeing a fresh track (wire), or its seeker with the
    // mark ahead of it and no rock in the way. Checked from raw state.
    game.run(`globalThis.__badSteer = []; on('steer', ({ missile: m, at }) => {
      const how = MUNITIONS[m.weapon].guidance, t = units.find(o => o.id === m.targetId);
      if (SEEKERS[how]) {
        const to = [at[0] - m.x, at[1] - m.y, at[2] - m.z], v = [m.vx, m.vy, m.vz];
        const cos = (to[0] * v[0] + to[1] * v[1] + to[2] * v[2]) / (Math.hypot(...to) * Math.hypot(...v) || 1);
        const clear = hasClearPath([m.x, m.y], [at[0], at[1]], (x, y) => !isRock(x, y) || (x === Math.floor(at[0] / TILE) && y === Math.floor(at[1] / TILE)));
        if (cos < Math.cos(SEEKER.fov) - 0.05 || !clear) __badSteer.push(m.weapon + ' from ' + m.sourceId + ' steered with no ' + how + ' contact');
        return;
      }
      const open = (a, b) => hasClearPath([a.x, a.y], [b.x, b.y], (x, y) => !isRock(x, y) || (x === Math.floor(b.x / TILE) && y === Math.floor(b.y / TILE)));
      const s = units.find(o => o.id === m.sourceId);
      const ok = !!t && (how === 'laser'
        ? units.some(d => d.team === m.team && d.hp > 0 && !d.silent && d.body?.modules.designator?.hp > 0 && distance(d, t) <= MODULE_ROLES.designator.range && open(d, t)) || drones.some(d => d.team === m.team && d.kind === 'overwatch' && distance(d, t) <= DRONES.overwatch.sight) || drones.some(d => d.team === m.team && d.kind === 'spotter' && d.hp > 0 && d.targetId === t.id && distance(d, t) <= DRONES.spotter.paint)
        : !!s && s.hp > 0 && open(s, t) && tracks[m.team].get(t.id)?.age === 0);
      if (!ok) __badSteer.push(m.weapon + ' from ' + m.sourceId + ' steered with no ' + how + ' contact');
    });`);
    // An ultimate only from a live lance mech with its reactor up, and never before its recharge is over.
    game.run(`globalThis.__badPower = []; { let last = new Map();
      on('missionStart', () => { last = new Map(); });
      on('ultimate', ({ unit }) => {
        const before = last.get(unit.id), r = unit.body.modules.reactor;
        if (before === undefined ? missionTime < ULTIMATE.first : missionTime - before < ULTIMATE.recharge) __badPower.push(unit.type + ' used its power early, at ' + missionTime.toFixed(1));
        if (unit.team !== PLAYER || unit.hp <= 0 || r.hp <= 0 || r.hot) __badPower.push(unit.type + ' used its power while out of action');
        last.set(unit.id, missionTime);
      }); }`);
    // Only a weapon module that is alive, on an intact part, not overheated, with a working
    // reactor may fire. Checked from raw state, not the game's own isWorking().
    // Salvage only on a win, never a shot-out, worn-out or free core module, and never more
    // than the pick limit. Counted from wrecks, not recoverWreck.
    game.run(`globalThis.__badSalvage = []; {
      const cores = ['reactor', 'sensor', 'sink', 'actuator'];
      const tally = u => {
        const rec = [], lost = []; let junk = 0, legs = null;
        const take = (item, c) => { if (cores.includes(item) || c < 0.25) junk++; else rec.push(item); };
        if (u.body) {
          for (const [id, m] of Object.entries(u.body.modules)) {
            const def = moduleOf(u, id), item = def?.item; if (!item) continue;
            if (m.hp <= 0) { lost.push(item); continue; }
            const part = u.body.parts[def.part];
            const c = part && part.state !== 'ok' ? Math.min(m.hp / m.max, 0.5) : m.hp / m.max;
            if (ITEMS[item].role !== 'actuator') take(item, c);
            else if (!legs || c > legs[1]) legs = [item, c];
          }
          if (legs) take(...legs);
        } else for (const item of statsOf(u).salvage ?? []) take(item, 0.5);
        return { rec, lost, junk };
      };
      const fresh = () => ({ start: (campaign.stores || []).length, scrap: campaign.scrap || 0, rec: [], lost: [], junk: 0 });
      const same = (a, b) => JSON.stringify(a.slice().sort()) === JSON.stringify(b.slice().sort());
      globalThis.__salvageWatch = fresh();
      on('missionStart', () => { __salvageWatch = fresh(); });
      on('destroy', ({ unit }) => {
        if (unit.team !== ENEMY) return;
        const got = tally(unit);
        __salvageWatch.rec.push(...got.rec); __salvageWatch.lost.push(...got.lost); __salvageWatch.junk += got.junk;
      });
      on('missionEnd', ({ won, mission }) => {
        const w = __salvageWatch, stores = campaign.stores || [], kept = lastSalvage.recovered || [], rec = kept.map(s => s.item);
        const gained = (campaign.scrap || 0) - w.scrap;
        if (!won) {
          if (stores.length !== w.start) __badSalvage.push('lost mission changed stores');
          if (rec.length) __badSalvage.push('lost mission recovered modules');
          if (lastSalvage.scrap || gained < 0) __badSalvage.push('lost mission changed scrap');
          return;
        }
        const limit = mode === 'run' ? ({ low: 2, mid: 3, high: 4 })[mission?.risk] ?? 3 : 4;
        const offered = (lastSalvage.picks || []).map(p => p.item);
        // A run win offers one rare module at most; the others are scrapped.
        const rares = w.rec.filter(id => ITEMS[id].rare), shown = offered.filter(id => ITEMS[id].rare);
        const expect = mode === 'run' && rares.length > 1
          ? [...w.rec.filter(id => !ITEMS[id].rare), rares.includes(shown[0]) ? shown[0] : rares[0]] : w.rec;
        if (!same(offered, expect)) __badSalvage.push('offered [' + offered.sort() + '] expected [' + expect.slice().sort() + ']');
        if (!same(lastSalvage.lost || [], w.lost)) __badSalvage.push('lost list differs from shot-out modules');
        if (rec.length !== Math.min(limit, expect.length)) __badSalvage.push('kept ' + rec.length + ' of ' + w.rec.length + ', limit ' + limit);
        const left = expect.slice();
        for (const item of rec) { const i = left.indexOf(item); if (i < 0) __badSalvage.push(item + ' kept but not on a wreck'); else left.splice(i, 1); }
        if (left.some(id => ITEMS[id].rare) && rec.some(id => !ITEMS[id].rare)) __badSalvage.push('common module kept over a rare one');
        if ((w.junk || w.rec.length > limit) && !(gained > 0)) __badSalvage.push('unkept salvage gave no scrap');
        for (const s of kept) if (!(s.condition >= 0.25)) __badSalvage.push(s.item + ' recovered at ' + s.condition);
        if (stores.length !== w.start + rec.length)
          __badSalvage.push('stores ' + stores.length + ' after recovering ' + rec.length);
        for (const s of stores) if (!(s.condition > 0)) __badSalvage.push('store ' + s.item + ' at ' + s.condition);
      });
    }`);
    game.run(`globalThis.__badFire = []; for (const name of ['fire', 'launch']) on(name, ({ unit, module }) => {
      if (!unit.body) return;
      const m = unit.body.modules[module], r = unit.body.modules.reactor, def = moduleOf(unit, module);
      const why = !m ? 'no weapon module' : m.hp <= 0 ? 'destroyed' : unit.body.parts[def.part].state !== 'ok' ? 'on a ' + unit.body.parts[def.part].state + ' ' + def.part
        : m.hot ? 'overheated' : m.jammed > 0 ? 'jammed' : r.hp <= 0 || r.hot ? 'reactor down' : '';
      if (why) __badFire.push(unit.type + '#' + unit.id + ' fired ' + module + ': ' + why);
    });`);
  }

  // Exact state of a unit and everything within 160px, enough to rebuild the moment in a
  // regression test: units = [...]; set x, y, path, order; then update().
  stateAround(id) {
    return JSON.parse(this.g.run(`{
      const u = units.find(o => o.id === ${id}), pick = o => ({ id: o.id, type: o.type, team: o.team, x: o.x, y: o.y, hp: o.hp, order: o.order, path: o.path });
      JSON.stringify(u ? { mission: campaign.mission, unit: pick(u), near: units.filter(o => o !== u && o.hp > 0 && distance(o, u) < 160).map(pick) } : null);
    }`));
  }

  // afterInput: called right after the bot acted, before any frame ran.
  check({ afterInput = false } = {}) {
    const s = JSON.parse(this.g.run(SNAPSHOT)), found = [];
    const add = (kind, detail, unitId) => {
      const key = kind + ':' + detail.replace(/[\d.]+/g, '#');
      if (this.seen.has(key)) return;
      this.seen.add(key);
      found.push({ kind, detail, t: +s.t.toFixed(1), ...(unitId !== undefined && { state: this.stateAround(unitId) }) });
    };
    for (const [kind, detail] of s.bad) add(kind, detail);
    if (s.mode === 'run' && s.phase === 'play')
      this.lastPlay = { credits: s.credits, crew: s.crew, wins: s.wins, reward: s.reward };
    if (this.lastPlay && s.wins > this.lastPlay.wins && s.phase !== 'play') {
      let purse = this.lastPlay.credits, paid = 0;
      for (const hand of this.lastPlay.crew) {
        const now = s.crew.find(c => c.id === hand.id);
        if (!now) continue;
        if (purse >= hand.upkeep) { purse -= hand.upkeep; paid += hand.upkeep; }
        else if (now.loyalty >= hand.loyalty)
          add('unpaid-upkeep', hand.id + ' stayed at loyalty ' + now.loyalty + ' without paying ' + hand.upkeep);
      }
      const earned = (this.lastPlay.reward || 0) + s.bounty + s.sides;
      if (s.credits !== this.lastPlay.credits - paid + earned)
        add('unpaid-upkeep', 'credits ' + s.credits + ' after win, expected ' + (this.lastPlay.credits - paid + earned) + ' (upkeep ' + paid + ', earned ' + earned + ')');
      this.lastPlay = { ...this.lastPlay, wins: s.wins };
    }
    if (this.lastMarks != null && s.marks < this.lastMarks && s.credits < this.lastCredits)
      add('heraldry-credits', 'marks ' + this.lastMarks + '→' + s.marks + ' and credits ' + this.lastCredits + '→' + s.credits);
    this.lastMarks = s.marks; this.lastCredits = s.credits;

    if (s.battle !== this.battle) { this.battle = s.battle; this.track.clear(); this.orders.clear(); this.lastT = s.t; }
    if (s.phase === 'paused' && s.t !== this.lastT && this.lastPhase === 'paused') add('pause', 'battle time moved while paused');
    this.lastT = s.t; this.lastPhase = s.phase;
    if (s.phase !== 'play') { this.doneSince = null; return found; }

    for (const [id, name, team, x, y, pathLen, order, dest, canWalk] of s.movers) {
      // A move order must end at its destination, not silently partway.
      if (team === 0 && this.watchOrders) {
        const o = this.orders.get(id);
        if (order === 'move' && pathLen) this.orders.set(id, { dest, from: [x, y] });
        else if (order === 'move' && afterInput) this.orders.delete(id); // a new order to somewhere unreachable
        else if (o && order !== 'move') {
          this.orders.delete(id);
          const left = Math.hypot(x - o.dest[0], y - o.dest[1]);
          if (order === null && left > ORDER_SLACK)
            add('order-dropped', `${name} gave up a move order ${Math.round(left)}px short of ${o.dest.map(Math.round)} (near ${Math.round(x)},${Math.round(y)})`, id);
        }
      }
      const t = this.track.get(id);
      // Legless or shut-down mechs can't walk; the clock starts again once they can.
      if (!t || !pathLen || !canWalk || Math.hypot(x - t.x, y - t.y) > 12) { this.track.set(id, { x, y, since: s.t }); continue; }
      const limit = team === 0 ? STUCK_SECONDS : ENEMY_STUCK_SECONDS;
      if (s.t - t.since > limit) add(team === 0 ? 'stuck' : 'stuck-enemy', `${name} has a route but stayed near ${Math.round(x)},${Math.round(y)} for ${limit}s`, id);
    }
    if (s.primariesDone) {
      this.doneSince ??= s.t;
      if (s.t - this.doneSince > SOFTLOCK_SECONDS) add('softlock', `primary objectives done ${SOFTLOCK_SECONDS}s ago but no win`);
    } else this.doneSince = null;
    return found;
  }
}

// Bugs fail the run. UX findings (clicks that didn't do what a player meant) and
// balance findings are warnings unless --strict.
const BUG_KINDS = new Set(['crash', 'power', 'nan', 'hp-overflow', 'body', 'debris', 'fired-module', 'shot-accounting', 'armor', 'damage-conservation', 'perception', 'missile', 'drone', 'point-defense', 'bounds', 'unwalkable', 'selection', 'economy', 'sound', 'leak',
  'objective', 'phase', 'overlay', 'pause', 'stuck', 'stuck-enemy', 'order-dropped', 'softlock', 'listener-error', 'nondeterminism', 'illegal-fit', 'salvage',
  'hangar-overflow', 'unpaid-upkeep', 'portrait', 'heraldry-credits']);
const UX_KINDS = new Set(['misclick', 'hud-blocked']);
const severityOf = kind => BUG_KINDS.has(kind) ? 'bug' : UX_KINDS.has(kind) ? 'ux' : 'balance';

module.exports = { Watcher, SNAPSHOT, severityOf, BUG_KINDS };
