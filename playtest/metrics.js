// Battle telemetry, collected from the game's event bus (js/events.js).
// Install once per loaded game; read with collect(). Per mission played.

const INSTALL = `{
  globalThis.__metrics = [];
  const cur = () => __metrics[__metrics.length - 1];
  const add = (obj, key, n) => { obj[key] = (obj[key] || 0) + n; };
  // Every briefing sets the battlefield up again; only fought missions are kept.
  on('missionStart', ({ mission }) => __metrics.at(-1)?.won === null && __metrics.pop());
  on('missionStart', ({ mission }) => __metrics.push({
    mission: mission.name, difficulty: option('difficulty'), dealt: {}, taken: {}, enemyDealt: {}, kills: {}, losses: [],
    shots: {}, blastToPlayer: 0, objectives: {}, won: null, time: 0, mechsLeft: 0, credits: 0, salvage: 0, hits: {}, friendly: 0, missiles: {} }));
  on('fire', ({ unit }) => { if (unit.team === PLAYER) add(cur().shots, unit.type, 1); });
  // Player rounds aimed at near (< half range) or far (> 3/4 range) targets: [hit the target, fired].
  on('impact', ({ shot, unit }) => {
    if (shot.team !== PLAYER || shot.splash) return;
    const reach = shot.aimDist / shot.range, bucket = reach < 0.5 ? 'near' : reach > 0.75 ? 'far' : null;
    if (!bucket) return;
    const h = ((cur().hits[shot.weapon] ??= {})[bucket] ??= [0, 0]);
    h[0] += unit?.id === shot.targetId || shot.passed.includes(shot.targetId) ? 1 : 0; h[1]++;
  });
  // Enemy seeker missiles at player mechs: [hit their mark, launched], split by whether the
  // mark carried a countermeasure for that seeker with a charge left.
  const fired = new WeakMap();
  on('launch', ({ unit, target }) => {
    if (unit.team !== ENEMY || !target.body) return;
    for (const m of missiles) {
      if (m.sourceId !== unit.id || m.born !== missionTime || !SEEKERS[m.guidance] || fired.has(m)) continue;
      const ready = modulesWith(target, 'cm').some(id => isWorking(target, id) && target.body.modules[id].ammo > 0
        && COUNTERS[m.guidance].includes(BODIES[target.type].modules[id].kind));
      const key = ready ? 'countered' : 'bare', tallies = [key, m.guidance + ' ' + key].map(k => cur().missiles[k] ??= [0, 0]);
      for (const t of tallies) t[1]++;
      fired.set(m, tallies);
    }
  });
  on('detonate', ({ missile, unit }) => { if (unit && unit.id === missile.targetId) for (const t of fired.get(missile) ?? []) t[0]++; });
  on('damage', ({ target, amount, source }) => {
    const m = cur(), dealt = Math.max(0, Math.min(amount, amount + target.hp)); // don't count overkill
    if (target.team === ENEMY && source?.team === PLAYER) add(m.dealt, source.type, dealt);
    if (target.team === PLAYER && source?.team === PLAYER && source !== target) m.friendly += dealt;
    if (target.team === PLAYER) {
      add(m.taken, target.type, dealt);
      if (!source) m.blastToPlayer += dealt; else add(m.enemyDealt, source.type, dealt);
    }
  });
  on('destroy', ({ unit }) => {
    if (unit.team === ENEMY) add(cur().kills, unit.type, 1);
    if (unit.team === PLAYER) cur().losses.push(unit.type);
  });
  on('objective', ({ objective }) => { cur().objectives[objective.text] = objective.status; });
  on('missionEnd', ({ won }) => {
    const m = cur();
    Object.assign(m, { won, time: missionTime, mechsLeft: playerUnits().length, salvage });
    for (const o of objectives) m.objectives[o.text] = o.status;
  });
}`;

const install = game => game.run(INSTALL);
const collect = game => JSON.parse(game.run('JSON.stringify(__metrics)'));

module.exports = { install, collect };
