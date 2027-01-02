// Persistent mech condition between missions. Structure wear carries; stock modules
// never do. Field crews restore structure to half for free; credits buy the rest.

const FIELD_FLOOR = 0.5;
const REPAIR_RATE = 6; // credits per missing condition point (hp share × 100, armor point)
const RUN_REPAIR_RATE = 2; // mechs in Contract Run: fixing from half costs about half a new hull

function captureMech(u) {
  if (!u?.body) return null;
  const parts = {}, modules = {};
  for (const [id, p] of Object.entries(u.body.parts))
    parts[id] = { share: p.max ? p.hp / p.max : 0, state: p.state, armor: { ...p.armor } };
  for (const [id, m] of Object.entries(u.body.modules)) {
    const def = moduleOf(u, id), stock = BODIES[u.type].mounts[id]?.stock;
    if (stock && def.item === stock) continue; // stock kit is replaced free
    modules[id] = { share: m.max ? m.hp / m.max : 0, item: def.item };
    const key = typeof unitKey === 'function' ? unitKey(u) : u.type;
    if (campaign.fitted?.[key]?.[id] && def.role !== 'actuator') {
      if (!(modules[id].share > 0)) { // shot-out fitted kit is lost, same as enemy salvage
        delete campaign.fitted[key][id];
        const stock = BODIES[u.type].mounts[id]?.stock;
        if (stock) campaign.loadouts[key][id] = stock;
        else delete campaign.loadouts[key][id];
        delete modules[id];
      } else campaign.fitted[key][id].condition = modules[id].share;
    }
  }
  settleActuatorWear(u, modules);
  return { parts, modules, wrecked: u.hp <= 0 };
}

function snapshotLance() {
  campaign.damage ??= {}; // what stayed in the hangar keeps its own
  const keys = typeof lanceIds === 'function' ? lanceIds() : ROSTER;
  for (const key of keys) {
    const u = units.find(o => o.team === PLAYER && (typeof unitKey === 'function' ? unitKey(o) : o.type) === key);
    if (u) campaign.damage[key] = captureMech(u);
    else delete campaign.damage[key];
  }
  if (mode !== 'run') fieldRepairAll();
}

function applyCondition(u) {
  const saved = campaign.damage?.[typeof unitKey === 'function' ? unitKey(u) : u.type];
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
    if (rec?.item !== moduleOf(u, id).item) { m.hp = m.max; continue; } // what sat here before keeps its own wear
    m.hp = m.max * rec.share;
  }
  syncHp(u);
}

function fieldRepair(saved, type) {
  if (!saved) return saved;
  const plate = BODIES[type].parts;
  for (const [id, p] of Object.entries(saved.parts)) {
    const floor = typeof shipFieldFloor === 'function' ? shipFieldFloor() : FIELD_FLOOR;
    if (p.share < floor || p.state !== 'ok') {
      p.share = Math.max(p.share, floor);
      p.state = 'ok';
    }
    const stock = plate[id].armor;
    for (const face of ['front', 'side', 'rear', 'top'])
      p.armor[face] = Math.max(p.armor[face] ?? 0, Math.round(stock[face] * floor));
  }
  if (saved.wrecked) {
    const floor = typeof shipFieldFloor === 'function' ? shipFieldFloor() : FIELD_FLOOR;
    for (const p of Object.values(saved.parts)) { p.share = Math.max(p.share, floor); p.state = 'ok'; }
    saved.wrecked = false;
  }
  return saved;
}

function fieldRepairAll() {
  if (!campaign.damage) return;
  const keys = typeof lanceIds === 'function' ? [...new Set([...(campaign.hangar || []).map(m => m.id), ...lanceIds()])] : ROSTER;
  for (const key of keys) if (campaign.damage[key]) fieldRepair(campaign.damage[key], typeof mechType === 'function' ? mechType(key) : key);
}

// A fitted part costs what it would in the inventory; one actuator item serves every leg.
function fittedRepairCost(key) {
  const recs = Object.values(campaign.fitted?.[key] || {}), legs = recs.filter(r => ITEMS[r.item].role === 'actuator');
  return recs.filter(r => !legs.includes(r) || r === legs[0]).reduce((sum, r) => sum + storeRepairCost(r), 0);
}

function missingCondition(type) {
  const saved = campaign.damage?.[type];
  if (!saved) return 0;
  const chassis = typeof mechType === 'function' ? mechType(type) : type;
  let miss = 0;
  for (const [id, p] of Object.entries(saved.parts || {})) {
    miss += (1 - p.share) * 100;
    const stock = BODIES[chassis].parts[id].armor;
    for (const face of ['front', 'side', 'rear', 'top']) miss += Math.max(0, stock[face] - (p.armor[face] ?? stock[face]));
  }
  const fit = campaignFit(type), own = campaign.fitted?.[type] || {}; // fitted parts: fittedRepairCost
  for (const [id, m] of Object.entries(saved.modules)) if (!own[id] && fit[id] === m.item) miss += (1 - m.share) * 100;
  return miss;
}

const repairCost = type => Math.ceil(missingCondition(type) * (mode === 'run' ? RUN_REPAIR_RATE : REPAIR_RATE)) + fittedRepairCost(type);

function mendMech(key) {
  if (campaign.damage) delete campaign.damage[key];
  for (const rec of Object.values(campaign.fitted?.[key] || {})) rec.condition = 1;
}

function repairMech(type) {
  const cost = repairCost(type);
  if (cost <= 0 || !payRepair(cost)) return false;
  mendMech(type);
  saveCampaign();
  return true;
}

function applyLanceCondition() {
  for (const u of units) if (u.team === PLAYER && u.body) { applyCondition(u); applyFittedCondition(u); }
}
