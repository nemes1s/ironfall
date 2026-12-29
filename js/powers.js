// Ultimates: one strong power per lance mech, on a long recharge (ULTIMATES, config.js). They are
// used through orders like everything else a player does, and built from what the battle already
// has: drones, lasers, shells and the damage rules.

const ultReadyAt = u => u.ultAt ?? ULTIMATE.first;
const ultWait = u => Math.max(0, ultReadyAt(u) - missionTime);
const workingGun = u => modulesWith(u, 'weapon').find(id => isWorking(u, id));
const canUlt = u => !!u?.body && !!ULTIMATES[u.type] && u.hp > 0 && !ultWait(u) && powered(u) && (!ULTIMATES[u.type].needsGun || !!workingGun(u));

// A planted Bulwark, and whoever it covers.
const planted = u => missionTime < (u.plantedUntil ?? 0);
const shielded = u => units.some(g => g.hp > 0 && g.team === u.team && planted(g) && distance(g, u) <= ULTIMATES.bulwark.radius);

// (x, y), or as far that way as `reach` goes.
function withinReach(u, x, y, reach) {
  const k = Math.min(1, reach / (Math.hypot(x - u.x, y - u.y) || 1));
  return [u.x + (x - u.x) * k, u.y + (y - u.y) * k];
}

const POWERS = {
  hare(u, x, y, rules) {
    const [sx, sy] = withinReach(u, x, y, rules.range);
    const drone = { id: -nextId++, drone: true, kind: 'overwatch', team: u.team, sourceId: u.id, bay: null, x: u.x, y: u.y, z: unitTop(u),
      life: DRONES.overwatch.life, hp: DRONES.overwatch.hp, angle: 0, targetId: null, spot: { x: sx, y: sy } };
    drones.push(drone);
    emit('droneLaunch', { unit: u, drone });
  },
  bulwark(u, x, y, rules) { u.plantedUntil = missionTime + rules.time; },
  // Everything on the line is hit in full, friend or foe; rock ends it.
  lancer(u, x, y, rules) {
    const gun = workingGun(u);
    u.torso = Math.atan2(y - u.y, x - u.x);
    const [mx, my, mz] = gunPoint(u, moduleOf(u, gun).muzzle), dir = [Math.cos(u.torso), Math.sin(u.torso), 0], reach = statsOf(u).range * rules.reach;
    const a = [mx, my, rules.height], b = [mx + dir[0] * reach, my + dir[1] * reach, rules.height], passed = [];
    let end = b;
    for (let hit; (hit = sweepShot(a, b, u.id, passed));) {
      if (!hit.unit) { end = lerp3(a, b, hit.t); break; }
      passed.push(hit.unit.id);
      const at = lerp3(a, b, hit.t), z = chestHeight(hit.unit);
      damage(hit.unit, statsOf(u).damage * rules.damage, u, { types: WEAPON_DAMAGE.laser, from: { x: u.x, y: u.y }, ray: { origin: [mx, my, z], dir }, pen: rules.pen });
      impactEffects([at[0], at[1], z], 'laser', '#d6e4ff', hit.unit);
    }
    for (const lift of [-1.5, 0, 1.5]) beams.push({ team: u.team, from: [mx, my, mz + lift], to: [end[0], end[1], end[2] + lift], life: 0.7, color: '#d6e4ff' });
    u.body.modules[gun].heat = Math.max(u.body.modules[gun].heat, HEAT.limit * rules.heat);
    u.firedAt = missionTime;
    SOUNDS.laser(u);
  },
  mortar(u, x, y, rules) {
    const [bx, by] = withinReach(u, x, y, rules.range);
    u.barrage = { x: bx, y: by, left: rules.shells, at: missionTime, until: missionTime + rules.time + rules.flight };
  },
};

function usePower(u, x, y) {
  if (!canUlt(u)) return;
  u.ultAt = missionTime + ULTIMATE.recharge;
  POWERS[u.type](u, x, y, ULTIMATES[u.type]);
  SOUNDS.power(u);
  emit('ultimate', { unit: u, x, y });
}

// One shell of a barrage, landing anywhere in the ring `flight` seconds from now.
function barrageShell(u, rules) {
  const gun = workingGun(u);
  if (!gun) return; // its tubes are gone or too hot: this round is lost
  const stats = statsOf(u), a = random() * 2 * PI, r = Math.sqrt(random()) * rules.radius;
  const x = u.barrage.x + Math.cos(a) * r, y = u.barrage.y + Math.sin(a) * r;
  const muzzle = gunPoint(u, moduleOf(u, gun).muzzle), length = Math.max(1, Math.hypot(x - muzzle[0], y - muzzle[1]));
  muzzleEffects(u, stats, muzzle);
  u.firedAt = missionTime;
  emit('fire', { unit: u, target: null, module: gun });
  shots.push({ x: muzzle[0], y: muzzle[1], startZ: muzzle[2], muzzle, speed: length / rules.flight, damage: stats.damage, splash: rules.splash, weapon: 'mortar',
    team: u.team, sourceId: u.id, targetId: -1, fromX: u.x, fromY: u.y, aimDist: length, range: rules.range, born: missionTime, pen: WEAPONS.mortar.pen, passed: [],
    targetX: x, targetY: y, endZ: 4, length });
  SOUNDS.whistle({ x, y }, rules.flight);
}

function updatePowers() {
  for (const u of units) {
    const b = u.barrage, rules = ULTIMATES.mortar;
    if (!b || u.hp <= 0) continue;
    while (b.left > 0 && missionTime >= b.at) { barrageShell(u, rules); b.left--; b.at += rules.time / rules.shells; }
    if (missionTime >= b.until) u.barrage = null;
  }
}
