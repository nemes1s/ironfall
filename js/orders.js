// Every change a player makes to a battle goes through here, as plain data naming the mechs and
// the final state: never "the selection" or "toggle". Solo applies an order at once; in co-op
// (coop.js) it goes to the server and comes back to every browser in the same turn.

let owners = null;    // co-op: whose each lance slot is, [player, ...]; null: all yours
let localPlayer = 0;
let sendOrder = null; // co-op: passes an order on instead of applying it

const isMine = u => u.team === PLAYER && (!owners || owners[u.slot] === localPlayer);
const myUnits = () => playerUnits().filter(isMine);
const giveOrder = order => { (sendOrder ?? applyOrder)(order); };

const MODES = ['heatOverride', 'silent', 'cmHold'];
const onMap = (v, size) => clamp(v, 0, size - 1);

const ORDERS = {
  move(group, { x, y }) { // into formation around the spot
    const cols = Math.ceil(Math.sqrt(group.length)), rows = Math.ceil(group.length / cols);
    group.forEach((u, i) => {
      const ox = (i % cols - (cols - 1) / 2) * FORMATION_SPACING;
      const oy = (Math.floor(i / cols) - (rows - 1) / 2) * FORMATION_SPACING;
      u.order = 'move';
      u.targetId = -1;
      u.path = findPath(u.x, u.y, x + ox, y + oy);
    });
  },
  jump(group, { x, y }) {
    const cols = Math.ceil(Math.sqrt(group.length)), rows = Math.ceil(group.length / cols);
    group.forEach((u, i) => {
      const ox = (i % cols - (cols - 1) / 2) * FORMATION_SPACING;
      const oy = (Math.floor(i / cols) - (rows - 1) / 2) * FORMATION_SPACING;
      if (typeof orderJump === 'function') orderJump(u, x + ox, y + oy);
    });
  },
  attack(group, { target }) {
    const foe = duel ? duelKnows(group[0].team, target) : liveUnit(target);
    if (!foe || foe.team === group[0].team) return;
    for (const u of group) { u.order = 'attack'; u.targetId = foe.id; u.repathTimer = 0; }
  },
  stop(group) { for (const u of group) { u.path = []; u.order = null; } },
  power(group, { x, y }) { usePower(group[0], x, y); },
  mode(group, { flag, on }) { if (MODES.includes(flag)) for (const u of group) u[flag] = !!on; },
};

// `player` gave this order; in co-op it can come from someone else's browser, so nothing in it
// is trusted: only their own live mechs, known kinds and finite numbers, on the map. In a duel
// the referee applies it, and `player` is the side.
function applyOrder(order, player = localPlayer) {
  if (!order || !Object.hasOwn(ORDERS, order.kind) || !Array.isArray(order.ids)) return;
  const side = duel ? player : PLAYER;
  const group = [...new Set(order.ids)].map(liveUnit).filter(u => u?.team === side && (!owners || owners[u.slot] === player));
  const { x = 0, y = 0 } = order;
  if (!group.length || !Number.isFinite(x) || !Number.isFinite(y)) return;
  if (duel) duel.side = side;
  ORDERS[order.kind](group, { ...order, x: onMap(x, WORLD_W), y: onMap(y, WORLD_H) });
}
