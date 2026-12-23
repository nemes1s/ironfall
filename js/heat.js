// Heat in mech bodies (numbers in bodies.js HEAT). Guns, legs, the reactor and thermal hits
// make it; links spread it; every node leaks it. Overheated modules stop working, and any
// node kept over the limit burns.

const nodesOf = (u, kind) => kind === 'part' ? u.body.parts : u.body.modules;
const heatCapacity = (u, kind, id) => (kind === 'part' ? BODIES[u.type].parts : BODIES[u.type].modules)[id].capacity ?? HEAT.capacity[kind];
const addHeat = (u, kind, id, units) => { nodesOf(u, kind)[id].heat += units / heatCapacity(u, kind, id); };

// Every link of a body type once, as [kindA, idA, kindB, idB].
const heatLinkCache = new Map();
function heatLinks(type) {
  if (!heatLinkCache.has(type)) {
    const def = BODIES[type], links = [];
    for (const [id, m] of Object.entries(def.modules)) links.push(['module', id, 'part', m.part]);
    for (const [id, p] of Object.entries(def.parts)) if (p.parent) links.push(['part', id, 'part', p.parent]);
    heatLinkCache.set(type, links);
  }
  return heatLinkCache.get(type);
}

function heatStep(u, dt) {
  const def = BODIES[u.type], b = u.body, cool = statsOf(u).dissipation ?? 1;
  const partOf = (kind, id) => kind === 'part' ? id : def.modules[id].part;
  const attached = (kind, id) => b.parts[partOf(kind, id)].state !== 'severed';
  const each = fn => {
    for (const id in b.parts) if (attached('part', id)) fn('part', id, b.parts[id]);
    for (const id in b.modules) if (attached('module', id)) fn('module', id, b.modules[id]);
  };

  if (isWorking(u, 'reactor')) addHeat(u, 'module', 'reactor', MODULE_ROLES.reactor.heat * dt);
  for (const [ka, a, kb, bb] of heatLinks(u.type)) {
    if (!attached(ka, a) || !attached(kb, bb)) continue;
    const na = nodesOf(u, ka)[a], nb = nodesOf(u, kb)[bb], flow = HEAT.conduct * (na.heat - nb.heat) * dt;
    na.heat -= flow / heatCapacity(u, ka, a);
    nb.heat += flow / heatCapacity(u, kb, bb);
  }
  each((kind, id, n) => {
    const sink = kind === 'module' && def.modules[id].role === 'sink' && isWorking(u, id);
    n.heat -= n.heat * Math.min(1, (sink ? MODULE_ROLES.sink.leak : HEAT.leak[kind]) * cool * dt);
  });
  for (const id in b.modules) {
    const m = b.modules[id];
    if (m.jammed > 0) m.jammed -= dt;
    if (!m.hot && m.hp > 0 && m.heat >= HEAT.limit) { m.hot = true; emit('overheat', { unit: u, node: id }); }
    else if (m.hot && m.heat < HEAT.restart) m.hot = false;
  }
  // Burning: collect first, since damage can destroy (and sever) parts under us.
  const burning = [];
  each((kind, id, n) => {
    const alive = kind === 'part' ? n.state === 'ok' : n.hp > 0;
    if (alive && n.heat > HEAT.limit) burning.push([kind, id, n.max * HEAT.burn * (n.heat / HEAT.limit - 1) * dt]);
  });
  for (const [kind, id, amount] of burning) {
    if (u.hp <= 0) return;
    damage(u, amount, null, { types: WEAPON_DAMAGE.heat, at: { part: partOf(kind, id), module: kind === 'module' ? id : null }, burn: true });
  }
}
