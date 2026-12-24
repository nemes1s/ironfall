// Persistent mech condition between missions. Structure wear carries; stock modules
// never do. Field crews restore structure to half for free; credits buy the rest.

const FIELD_FLOOR = 0.5;
const REPAIR_RATE = 6; // credits per missing condition point (hp share × 100, armor point)

function captureMech(u) {
  if (!u?.body) return null;
  const parts = {}, modules = {};
  for (const [id, p] of Object.entries(u.body.parts))
    parts[id] = { share: p.max ? p.hp / p.max : 0, state: p.state, armor: { ...p.armor } };
  for (const [id, m] of Object.entries(u.body.modules)) {
    const def = moduleOf(u, id), stock = BODIES[u.type].mounts[id]?.stock;
    if (stock && def.item === stock) continue; // stock kit is replaced free
    modules[id] = { share: m.max ? m.hp / m.max : 0, item: def.item };
    if (campaign.fitted?.[u.type]?.[id]) campaign.fitted[u.type][id].condition = modules[id].share;
  }
  return { parts, modules, wrecked: u.hp <= 0 };
}

function snapshotLance() {
  campaign.damage = {};
  for (const type of ROSTER) {
    const u = units.find(o => o.team === PLAYER && o.type === type);
    if (u) campaign.damage[type] = captureMech(u);
  }
  fieldRepairAll();
}

function applyCondition(u) {
  const saved = campaign.damage?.[u.type];
  if (!saved || !u.body) return;
  const plate = BODIES[u.type].parts;
  for (const [id, part] of Object.entries(u.body.parts)) {
    const s = saved.parts[id];
    if (!s) continue;
    part.hp = part.max * s.share;
    part.state = s.state;
    if (s.armor) part.armor = { ...s.armor };
    if (part.state === 'ok' && part.hp <= 0) part.state = 'destroyed';
  }
  for (const [id, m] of Object.entries(u.body.modules)) {
    const rec = saved.modules[id];
    if (!rec) { m.hp = m.max; continue; }
    m.hp = m.max * rec.share;
  }
  syncHp(u);
}

function fieldRepair(saved, type) {
  if (!saved) return saved;
  const plate = BODIES[type].parts;
  for (const [id, p] of Object.entries(saved.parts)) {
    if (p.share < FIELD_FLOOR || p.state !== 'ok') {
      p.share = Math.max(p.share, FIELD_FLOOR);
      p.state = 'ok';
    }
    const stock = plate[id].armor;
    for (const face of ['front', 'side', 'rear', 'top'])
      p.armor[face] = Math.max(p.armor[face] ?? 0, Math.round(stock[face] * FIELD_FLOOR));
  }
  if (saved.wrecked) {
    for (const p of Object.values(saved.parts)) { p.share = Math.max(p.share, FIELD_FLOOR); p.state = 'ok'; }
    saved.wrecked = false;
  }
  return saved;
}

function fieldRepairAll() {
  if (!campaign.damage) return;
  for (const type of ROSTER) if (campaign.damage[type]) fieldRepair(campaign.damage[type], type);
}

function missingCondition(type) {
  const saved = campaign.damage?.[type];
  if (!saved) return 0;
  let miss = 0;
  for (const [id, p] of Object.entries(saved.parts)) {
    miss += (1 - p.share) * 100;
    const stock = BODIES[type].parts[id].armor;
    for (const face of ['front', 'side', 'rear', 'top']) miss += Math.max(0, stock[face] - (p.armor[face] ?? stock[face]));
  }
  for (const m of Object.values(saved.modules)) miss += (1 - m.share) * 100;
  return miss;
}

const repairCost = type => Math.ceil(missingCondition(type) * REPAIR_RATE);

function repairMech(type) {
  const cost = repairCost(type);
  if (!campaign.damage?.[type] || cost <= 0 || campaign.credits < cost) return false;
  campaign.credits -= cost;
  delete campaign.damage[type];
  saveCampaign();
  return true;
}

function applyLanceCondition() {
  for (const u of units) if (u.team === PLAYER && u.body) { applyCondition(u); applyFittedCondition(u); }
}
