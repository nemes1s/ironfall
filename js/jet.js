// Jump packs: player jump order, limited fuel, range from pack kind/count and mech weight.

const JUMP_AIR = 0.4; // seconds in the air; a hop may cross rock

const jetIds = u => (u.body ? modulesWith(u, 'jet').filter(id => isWorking(u, id)) : []);
const mechWeight = u => Math.max(1, (statsOf(u).maxHp || 100) / 100);
const jumpThrust = u => jetIds(u).reduce((sum, id) => sum + (moduleOf(u, id).thrust || 0), 0);
const jumpFuelLeft = u => jetIds(u).reduce((sum, id) => sum + (u.body.modules[id].fuel || 0), 0);

function refillJets(u) {
  if (!u?.body) return;
  for (const id of modulesWith(u, 'jet')) {
    const cap = moduleOf(u, id).fuel || 0;
    u.body.modules[id].fuel = cap;
  }
}

function jumpRange(u) {
  const thrust = jumpThrust(u), fuel = jumpFuelLeft(u);
  if (!(thrust > 0 && fuel > 0)) return 0;
  return fuel * thrust / mechWeight(u);
}

function spendJumpFuel(u, cost) {
  let left = cost;
  for (const id of jetIds(u)) {
    const have = u.body.modules[id].fuel || 0;
    const take = Math.min(have, left);
    u.body.modules[id].fuel = have - take;
    left -= take;
    if (left <= 1e-9) break;
  }
}

function orderJump(u, x, y) {
  if (!u?.body || u.hp <= 0) return false;
  if (!inBounds(Math.floor(x / TILE), Math.floor(y / TILE)) || !isWalkableAt(x, y)) return false;
  const dist = Math.hypot(x - u.x, y - u.y);
  if (dist < 4) return false;
  const thrust = jumpThrust(u);
  if (!(thrust > 0)) return false;
  const cost = dist * mechWeight(u) / thrust;
  if (jumpFuelLeft(u) + 1e-9 < cost) return false;
  spendJumpFuel(u, cost);
  u.jump = { x0: u.x, y0: u.y, x1: x, y1: y, t: 0, dur: JUMP_AIR };
  u.path = [];
  u.order = 'jump';
  u.targetId = -1;
  return true;
}

function updateJump(u, dt) {
  if (!u.jump) return false;
  u.jump.t += dt;
  const k = Math.min(1, u.jump.t / u.jump.dur);
  u.x = u.jump.x0 + (u.jump.x1 - u.jump.x0) * k;
  u.y = u.jump.y0 + (u.jump.y1 - u.jump.y0) * k;
  u.z = Math.sin(k * PI) * 28;
  u.heading = Math.atan2(u.jump.y1 - u.jump.y0, u.jump.x1 - u.jump.x0);
  if (k >= 1) {
    u.x = u.jump.x1;
    u.y = u.jump.y1;
    u.z = 0;
    u.jump = null;
    u.order = null;
  }
  return true;
}

let jumpArmed = false;
