// Salvage, stores and the basic shop. Kill credits stay on the `bounty` counter.

let wrecks = [];
let playerWrecks = [];
let nextStore = 1;
let lastSalvage = { recovered: [], lost: [], mechs: [] };

on('missionStart', () => { wrecks = []; playerWrecks = []; lastSalvage = { recovered: [], lost: [], mechs: [] }; });
on('destroy', e => {
  if (e.unit.team === ENEMY) wrecks.push(e.unit);
  if (e.unit.team === PLAYER && e.unit.body) playerWrecks.push(e.unit);
});

const storeByUid = uid => campaign.stores.find(s => s.uid === uid);

function addStore(item, condition) {
  const row = { uid: nextStore++, item, condition: Math.max(0, Math.min(1, condition)) };
  campaign.stores.push(row);
  return row;
}

function recoverWreck(u) {
  const recovered = [], lost = [];
  if (u.body) {
    for (const [id, m] of Object.entries(u.body.modules)) {
      const def = moduleOf(u, id), item = def.item;
      if (!item) continue;
      if (m.hp <= 0) { lost.push(item); continue; }
      let condition = m.hp / m.max;
      const part = u.body.parts[def.part];
      if (part && part.state !== 'ok') condition = Math.min(condition, 0.5);
      recovered.push({ item, condition });
    }
    return { recovered: scrapOneActuator(recovered), lost };
  }
  for (const item of statsOf(u).salvage ?? []) recovered.push({ item, condition: 0.5 });
  return { recovered, lost };
}

function recoverSalvage() {
  lastSalvage = { recovered: [], lost: [], mechs: [] };
  for (const u of wrecks) {
    const got = recoverWreck(u);
    lastSalvage.recovered.push(...got.recovered);
    lastSalvage.lost.push(...got.lost);
  }
  if (typeof recoverMechHulls === 'function') {
    lastSalvage.mechs = recoverMechHulls([...playerWrecks, ...wrecks.filter(u => u.body)]);
  }
  settleSalvage(lastSalvage.recovered); // after hulls, so picks weigh what they can carry
  wrecks = [];
  playerWrecks = [];
}

function buyItem(item) {
  const def = ITEMS[item];
  if (!def?.shop || isScrap(item, 1) || campaign.credits < def.price) return false;
  campaign.credits -= def.price;
  addStore(item, 1);
  saveCampaign();
  return true;
}

function repairStore(uid) {
  const row = storeByUid(uid);
  if (!row || row.condition >= 1) return false;
  if (!payRepair(storeRepairCost(row))) return false;
  row.condition = 1;
  saveCampaign();
  return true;
}

function sellStore(uid) {
  const i = campaign.stores.findIndex(s => s.uid === uid);
  if (i < 0) return 0;
  const [row] = campaign.stores.splice(i, 1);
  const refund = sellPrice(row);
  campaign.credits += refund;
  saveCampaign();
  return refund;
}

function migrateCampaign(saved) {
  const base = newCampaign();
  const c = { ...base, ...saved };
  c.upgrades = { ...base.upgrades, ...saved.upgrades };
  c.stores ??= [];
  c.loadouts ??= Object.fromEntries(ROSTER.map(type => [type, stockFit(type)]));
  c.fitted ??= Object.fromEntries(ROSTER.map(type => [type, {}]));
  c.damage ??= {};
  nextStore = Math.max(1, ...c.stores.map(s => s.uid + 1), 1);
  if (typeof migrateScrap === 'function') migrateScrap(c); // scrap.js does the first one itself
  return ensureShip(c);
}

const campaignFit = key => campaign.loadouts?.[key] ?? stockFit(typeof mechType === 'function' ? mechType(key) : key);
const sameFit = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Stock fits clone BODIES.modules so tests that patch that table still land on the unit.
const spawnFit = key => {
  const type = typeof mechType === 'function' ? mechType(key) : key;
  const fit = campaignFit(key);
  return sameFit(fit, stockFit(type)) ? undefined : fit;
};

const sizeOk = (item, mount) => SIZE_RANK[item.size] <= SIZE_RANK[mount.size];
const CORE_ACCEPTS = ['reactor', 'sensor', 'sink', 'actuator'];
const coreMounts = type => Object.entries(BODIES[type]?.mounts || {}).filter(([, m]) => CORE_ACCEPTS.includes(m.accepts)).map(([id]) => id);
const actuatorMounts = type => Object.entries(BODIES[type]?.mounts || {}).filter(([, m]) => m.accepts === 'actuator').map(([id]) => id);
const CORE_MOUNTS = ['reactor', 'sensor', 'sink', 'actL', 'actR'];
const isCoreMount = (type, mount) => coreMounts(typeof mechType === 'function' ? mechType(type) : type).includes(mount);

function fitHasGun(type, fit) {
  return Object.entries(fit).some(([id, item]) => {
    const role = ITEMS[item]?.role, mount = BODIES[type].mounts[id];
    return mount && (role === 'weapon' || role === 'launcher');
  });
}

function legalFit(type, fit) {
  type = typeof mechType === 'function' ? mechType(type) : type;
  const mounts = BODIES[type].mounts;
  for (const id of coreMounts(type)) if (!fit[id] || ITEMS[fit[id]]?.role !== mounts[id].accepts) return false;
  const acts = actuatorMounts(type).map(id => fit[id]);
  if (acts.some(item => item !== acts[0])) return false;
  for (const [id, itemId] of Object.entries(fit)) {
    if (!itemId) continue;
    const mount = mounts[id], item = ITEMS[itemId];
    if (!mount || !item || item.role !== mount.accepts || !sizeOk(item, mount) || !bayKindOk(item, mount)) return false;
  }
  return fitHasGun(type, fit);
}

// Power still missing with `item` on `mount`, upgrades and the rest of the fit included; 0 if it runs.
function powerShort(key, mount, item) {
  const chassis = chassisOf(key), next = { ...campaignFit(key), [mount]: item };
  const draw = Object.values(next).reduce((sum, id) => sum + itemPower(id), 0);
  const upgrades = Object.keys(UPGRADES).reduce((sum, up) => sum + levelOf(key, up) * UPGRADES[up].power, 0);
  return Math.max(0, upgrades + draw - POWER_SUPPLY[chassis] - stockDraw(chassis) - (ITEMS[next.reactor]?.supply || 0));
}

function returnFitted(type, mount) {
  const rec = campaign.fitted[type]?.[mount];
  if (!rec) return;
  stowModule(rec.item, rec.condition);
  delete campaign.fitted[type][mount];
}

function fitStore(type, mount, uid) {
  const key = type, chassis = typeof mechType === 'function' ? mechType(type) : type;
  const row = storeByUid(uid), slot = BODIES[chassis]?.mounts[mount];
  if (!row || !slot) return false;
  const item = ITEMS[row.item];
  if (!item || item.role !== slot.accepts || !sizeOk(item, slot) || !bayKindOk(item, slot)) return false;
  if (item.role === 'actuator') return fitPair(type, row);
  const next = { ...campaignFit(key), [mount]: row.item };
  if (!legalFit(chassis, next)) return false;
  if (powerShort(key, mount, row.item)) return false;
  returnFitted(type, mount);
  campaign.stores = campaign.stores.filter(s => s.uid !== uid);
  campaign.loadouts[type] = next;
  campaign.fitted[type] ??= {};
  campaign.fitted[type][mount] = { item: row.item, condition: row.condition };
  saveCampaign();
  return true;
}

// One actuator item serves every leg.
function fitPair(type, row) {
  const chassis = typeof mechType === 'function' ? mechType(type) : type;
  const mounts = actuatorMounts(chassis);
  const next = { ...campaignFit(type) };
  for (const id of mounts) next[id] = row.item;
  if (!legalFit(chassis, next)) return false;
  returnActuators(type, mounts);
  campaign.stores = campaign.stores.filter(s => s.uid !== row.uid);
  campaign.loadouts[type] = next;
  campaign.fitted[type] ??= {};
  for (const id of mounts) campaign.fitted[type][id] = { item: row.item, condition: row.condition };
  saveCampaign();
  return true;
}

function stripMount(type, mount) {
  if (isCoreMount(type, mount)) return false;
  const next = { ...campaignFit(type) };
  delete next[mount];
  if (!legalFit(type, next)) return false;
  returnFitted(type, mount);
  campaign.loadouts[type] = next;
  saveCampaign();
  return true;
}

function fitStock(type, mount) {
  const chassis = typeof mechType === 'function' ? mechType(type) : type;
  const stock = BODIES[chassis].mounts[mount]?.stock;
  const accepts = BODIES[chassis].mounts[mount].accepts;
  if (!stock && !isCoreMount(chassis, mount) && !['weapon', 'cm', 'designator', 'droneBay', 'pd', 'launcher', 'jet'].includes(accepts))
    return false;
  if (ITEMS[campaignFit(type)[mount]]?.role === 'actuator') {
    returnActuators(type, actuatorMounts(chassis));
    for (const id of actuatorMounts(chassis)) campaign.loadouts[type][id] = 'actuator';
    saveCampaign();
    return true;
  }
  const next = { ...campaignFit(type) };
  if (stock) next[mount] = stock; else delete next[mount];
  if (stock && powerShort(type, mount, stock)) return false; // the stock reactor feeds less than a heavy one
  if (!legalFit(type, next) && stock) return false;
  if (!stock && !legalFit(type, next)) return false;
  returnFitted(type, mount);
  campaign.loadouts[type] = next;
  saveCampaign();
  return true;
}

function applyFittedCondition(u) {
  const key = typeof unitKey === 'function' ? unitKey(u) : u.type;
  const recs = campaign.fitted?.[key];
  if (!recs || !u.body) return;
  for (const [id, rec] of Object.entries(recs)) {
    const m = u.body.modules[id];
    if (!m) continue;
    m.hp = m.max * rec.condition;
  }
  syncHp(u);
}

campaign = migrateCampaign(campaign);
